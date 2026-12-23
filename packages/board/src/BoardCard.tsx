import type { CSSProperties, MouseEvent, ReactNode } from "react";

// The parts of a card's content. The shell around them (drag, selection, focus)
// belongs to KanbanBoard.

export interface BoardMark {
  tone: "warn" | "danger" | "info";
  label: string;
}

export interface BoardCardProps {
  title: ReactNode;
  /** Left of the foot: type or level pills. */
  badges?: ReactNode;
  /** Right of the foot: agent miniatures, an action. */
  foot?: ReactNode;
  /** A strip that says what is wrong or worth knowing, e.g. "blocked: reason". */
  mark?: BoardMark;
  /** Between the title and the foot: a chat thumbnail, a mascot. */
  children?: ReactNode;
}

export function BoardCard({ title, badges, foot, mark, children }: BoardCardProps) {
  return (
    <>
      <div className="lb-board-card-title">{title}</div>
      {mark && (
        <div className={`lb-board-mark lb-board-mark-${mark.tone}`} title={mark.label}>
          {mark.label}
        </div>
      )}
      {children != null && <div className="lb-board-card-slot">{children}</div>}
      {(badges || foot) && (
        <div className="lb-board-card-foot">
          {badges}
          {foot && <span className="lb-board-card-foot-end">{foot}</span>}
        </div>
      )}
    </>
  );
}

export function BoardPill({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <span className="lb-board-pill" title={title}>
      {children}
    </span>
  );
}

// A button in a card must not select the card or start its drag.
const stop = (e: MouseEvent) => e.stopPropagation();
const only = (onClick: () => void) => (e: MouseEvent) => {
  e.stopPropagation();
  onClick();
};

export interface BoardMiniProps {
  /** What the button is and does: its tooltip and accessible name. */
  label: string;
  /** Default "idle". */
  state?: "running" | "attention" | "idle";
  color?: string;
  onClick: () => void;
  /** The icon. */
  children: ReactNode;
}

/** A round button for an agent working on the card. */
export function BoardMini({ label, state = "idle", color, onClick, children }: BoardMiniProps) {
  const style: CSSProperties | undefined = color ? { color } : undefined;
  return (
    <button
      type="button"
      className={`lb-board-mini lb-board-mini-${state}`}
      title={label}
      aria-label={label}
      style={style}
      draggable={false}
      onMouseDown={stop}
      onClick={only(onClick)}
    >
      {children}
    </button>
  );
}

export interface BoardActionProps {
  title?: string;
  onClick: () => void;
  children: ReactNode;
}

/** A pill button for something the card asks of a person. */
export function BoardAction({ title, onClick, children }: BoardActionProps) {
  return (
    <button
      type="button"
      className="lb-board-action"
      title={title}
      draggable={false}
      onMouseDown={stop}
      onClick={only(onClick)}
    >
      {children}
    </button>
  );
}
