import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BoardCard } from "./BoardCard";
import {
  dropState,
  groupByColumn,
  layoutColumns,
  type BoardColumn,
  type CanDrop,
  type DragInfo,
  type DropState,
} from "./lib/board";

export interface BoardLabels {
  /** The board's accessible name. */
  board: string;
  /** Text in a column with no cards. */
  empty: string;
  /** The keyboard move button and its list. */
  moveTo: string;
  /** The title the default card shows for an item without one. */
  untitled: string;
  /** The number beside a column's name. */
  count: (n: number) => string;
}

const LABELS: BoardLabels = {
  board: "Board",
  empty: "",
  moveTo: "Move to",
  untitled: "(untitled)",
  count: (n) => String(n),
};

export interface CardState {
  selected: boolean;
  dragging: boolean;
  draggable: boolean;
}

export interface KanbanBoardProps<T> {
  /** In this order, drawn even when empty. */
  columns: readonly BoardColumn[];
  items: readonly T[];
  itemId: (item: T) => string;
  itemColumn: (item: T) => string | undefined | null;
  /** Items whose column is not in `columns`: "hide" (default), or "append" to
   *  add a column per such value after the listed ones. */
  unlisted?: "hide" | "append";
  /** May this card be moved at all. Default: yes when `onMove` is given. */
  canDrag?: (item: T) => boolean;
  /** May this card go to this column. Default: any. Not asked about the card's
   *  own column. */
  canDrop?: CanDrop;
  onMove?: (id: string, to: string, from: string | undefined) => void;
  /** The drag in progress, for a host whose drag can start outside the board
   *  (null = none). The outside element must put the item's id in the drag's
   *  "text/plain" data. When omitted, the board tracks its own cards' drag. */
  dragging?: DragInfo | null;
  onDragStart?: (id: string) => void;
  onDragEnd?: () => void;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** The content inside the card. Default: a BoardCard with the item's `title`. */
  renderCard?: (item: T, state: CardState) => ReactNode;
  /** An extra row under the column's name. */
  renderColumnHeader?: (column: BoardColumn, count: number) => ReactNode;
  labels?: Partial<BoardLabels>;
  className?: string;
  /** Omitted: an ancestor's data-theme and the host's variables decide. */
  theme?: "light" | "dark";
}

const COLUMN_CLASS: Record<DropState, string> = {
  idle: "",
  source: "",
  target: " lb-board-col-target",
  blocked: " lb-board-col-blocked",
};

function titleOf(item: unknown): string {
  const title = item && typeof item === "object" ? (item as { title?: unknown }).title : undefined;
  return typeof title === "string" ? title : "";
}

export function KanbanBoard<T>({
  columns,
  items,
  itemId,
  itemColumn,
  unlisted = "hide",
  canDrag,
  canDrop,
  onMove,
  dragging,
  onDragStart,
  onDragEnd,
  selectedId,
  onSelect,
  renderCard,
  renderColumnHeader,
  labels,
  className,
  theme,
}: KanbanBoardProps<T>) {
  const text = { ...LABELS, ...labels };
  const [ownDrag, setOwnDrag] = useState<DragInfo | null>(null);
  const drag = dragging === undefined ? ownDrag : dragging;

  const shown = useMemo(
    () => layoutColumns(columns, items, itemColumn, unlisted),
    [columns, items, itemColumn, unlisted],
  );
  const groups = useMemo(() => groupByColumn(shown, items, itemColumn), [shown, items, itemColumn]);

  const endDrag = () => {
    setOwnDrag(null);
    onDragEnd?.();
  };

  // An agent can move the card while a person drags it. Its element is then
  // replaced by one in another column, and a removed element gets no dragend.
  const lostDrag =
    ownDrag !== null && !groups.get(ownDrag.from ?? "")?.some((item) => itemId(item) === ownDrag.id);
  useEffect(() => {
    if (lostDrag) endDrag();
    // endDrag is a new function each render; only losing the card matters.
  }, [lostDrag]);

  const stateOf = (of: DragInfo | null, column: string) => dropState(of, column, onMove ? canDrop : () => false);

  return (
    <div
      className={"lb-board" + (className ? ` ${className}` : "")}
      data-theme={theme}
      role="group"
      aria-label={text.board}
    >
      {shown.map((column) => {
        const name = column.label ?? column.key;
        const cards = groups.get(column.key) ?? [];
        const state = stateOf(drag, column.key);
        const header = renderColumnHeader?.(column, cards.length);
        return (
          <section
            key={column.key}
            className={"lb-board-col" + COLUMN_CLASS[state]}
            aria-label={name}
            onDragOver={(e) => {
              if (state === "target") e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              const id = e.dataTransfer.getData("text/plain");
              // Only the item canDrop was asked about may land.
              if (drag && state === "target" && id === drag.id) onMove?.(id, column.key, drag.from);
              endDrag();
            }}
          >
            <header className="lb-board-col-head">
              <span className="lb-board-col-name" title={name}>
                {name}
              </span>
              <span className="lb-board-col-count">{text.count(cards.length)}</span>
            </header>
            {header != null && header !== false && <div className="lb-board-col-extra">{header}</div>}
            {cards.length === 0 ? (
              <div className="lb-board-empty">{text.empty}</div>
            ) : (
              <div className="lb-board-col-body" role="list" aria-label={name}>
                {cards.map((item) => {
                  const id = itemId(item);
                  const draggable = canDrag ? canDrag(item) : onMove !== undefined;
                  const card: CardState = { selected: id === selectedId, dragging: id === drag?.id, draggable };
                  const from: DragInfo = { id, from: column.key };
                  return (
                    <div
                      key={id}
                      role="listitem"
                      tabIndex={0}
                      aria-current={card.selected || undefined}
                      className={
                        "lb-board-card" +
                        (draggable ? "" : " lb-board-card-fixed") +
                        (card.selected ? " lb-board-card-selected" : "") +
                        (card.dragging ? " lb-board-card-dragging" : "")
                      }
                      draggable={draggable}
                      onClick={() => onSelect?.(id)}
                      onKeyDown={(e) => {
                        // Not a key pressed on a button inside the card.
                        if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
                        e.preventDefault();
                        onSelect?.(id);
                      }}
                      onDragStart={
                        draggable
                          ? (e) => {
                              e.dataTransfer.setData("text/plain", id);
                              e.dataTransfer.effectAllowed = "move";
                              if (dragging === undefined) setOwnDrag(from);
                              onDragStart?.(id);
                            }
                          : undefined
                      }
                      onDragEnd={draggable ? endDrag : undefined}
                    >
                      {renderCard ? renderCard(item, card) : <BoardCard title={titleOf(item) || text.untitled} />}
                      {draggable && (
                        <MoveMenu
                          label={text.moveTo}
                          targets={shown.filter((c) => stateOf(from, c.key) === "target")}
                          onPick={(to) => onMove?.(id, to, column.key)}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Moving a card without a pointer. The list opens inside the card, not over
 *  it: the column scrolls and would clip a popover. */
function MoveMenu({
  label,
  targets,
  onPick,
}: {
  label: string;
  targets: BoardColumn[];
  onPick: (to: string) => void;
}) {
  const [open, setOpen] = useState(false);
  if (targets.length === 0) return null;
  return (
    <div
      className="lb-board-move"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
          // The focused target button is about to go; keep the focus here.
          e.currentTarget.querySelector("button")?.focus();
        }
      }}
    >
      <button
        type="button"
        className="lb-board-move-toggle"
        title={label}
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        ⋯
      </button>
      {open && (
        <div className="lb-board-move-list" role="group" aria-label={label}>
          <span className="lb-board-move-label">{label}</span>
          {targets.map((c) => (
            <button
              key={c.key}
              type="button"
              className="lb-board-move-target"
              onClick={() => {
                setOpen(false);
                onPick(c.key);
              }}
            >
              {c.label ?? c.key}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
