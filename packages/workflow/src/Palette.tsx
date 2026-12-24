import { useEffect, useRef, useState } from "react";
import {
  Bot,
  Brain,
  Cable,
  CalendarClock,
  Equal,
  FileText,
  Flag,
  GitFork,
  Merge,
  Send,
  Signpost,
  Square,
  TextCursorInput,
  Variable,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { PALETTE_GROUPS, entriesInGroup, type PaletteEntry } from "./lib/palette";
import { useWorkflowI18n } from "./i18n";
import type { WorkflowMessages } from "./i18n/en";

// The node palette — RFC CZ C12 — as a rail of icons down the left edge. Each
// entry is one button: its name is the button's own (hidden) text, and its
// name and hint show beside it on hover and on keyboard focus.
//
// Grouped by what a node DOES rather than by what it compiles to, because the
// question an operator is answering is "where does work come from / who does it
// / what does it carry / where does it end", not "which handler kind".
//
// EXTERNAL entries (C11) are listed and not clickable. Hiding them would be
// worse: a Starter reads a channel something must publish to, and if the canvas
// never mentions schedules an operator has no way to learn that a cron feeding
// that channel is how the workflow starts. Shown-and-explained beats absent.

export interface PaletteProps {
  onPlace: (entry: PaletteEntry) => void;
  disabled?: boolean;
  /** Place a reference to an existing channel. Absent: the channel entry is
   *  shown and not offered, like an external one. */
  onPlaceChannel?: (name: string) => void;
  /** Declared channel names, offered as suggestions — free text is still
   *  allowed, because a team may be authored before its channels exist. */
  channelNames?: readonly string[];
  /** Place a Document or Memory node by name; returns why it cannot, if so.
   *  Absent: those entries are shown and not offered. */
  onPlaceBinding?: (kind: "document" | "memory", ref: string) => string | undefined;
}

/** An entry's icon, by its id. An entry this build has no icon for gets a
 *  plain square, so a new kind is still placeable. */
const ICONS: Record<string, LucideIcon> = {
  starter: Zap,
  input: TextCursorInput,
  trigger: CalendarClock,
  agent: Bot,
  parallel: GitFork,
  consolidator: Merge,
  decision: Signpost,
  variable: Variable,
  docref: FileText,
  memref: Brain,
  vars: Equal,
  channelref: Cable,
  publish: Send,
  terminal: Flag,
};

function Face({ entry, note }: { entry: PaletteEntry; note?: string }) {
  const { t } = useWorkflowI18n();
  const Icon = ICONS[entry.id] ?? Square;
  return (
    <>
      <Icon size={18} aria-hidden="true" />
      <span className="lb-wf-sr">
        {entryLabel(entry, t)}
        {note ? ` (${note})` : ""}
      </span>
    </>
  );
}

/** What shows beside an entry: its name, then what it is for. */
function tip(entry: PaletteEntry, t: WorkflowMessages, note?: string): string {
  return `${entryLabel(entry, t)}${note ? ` (${note})` : ""}\n${entryHint(entry, t)}`;
}

/** A name form stands over the graph, so it goes away like any popover: on
 *  Escape, and on a press anywhere outside it and its icon. */
function useDismiss(open: boolean, close: () => void) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return box;
}

/** A Document / Memory entry: a name first, then the node. */
function BindingPick({
  entry,
  disabled,
  onPlaceBinding,
}: {
  entry: PaletteEntry;
  disabled?: boolean;
  onPlaceBinding?: PaletteProps["onPlaceBinding"];
}) {
  const { t } = useWorkflowI18n();
  const [open, setOpen] = useState(false);
  const [ref, setRef] = useState("");
  const [error, setError] = useState<string>();
  const box = useDismiss(open, () => setOpen(false));
  const kind = entry.binding!;
  return (
    <div className="lb-wf-palette__ref" ref={box}>
      <button
        type="button"
        className="lb-wf-palette__item lb-wf-tip"
        data-tip={open ? undefined : tip(entry, t)}
        disabled={disabled || !onPlaceBinding}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        <Face entry={entry} />
      </button>
      {open && onPlaceBinding && (
        <form
          className="lb-wf-palette__pick"
          onSubmit={(e) => {
            e.preventDefault();
            const why = onPlaceBinding(kind, ref);
            setError(why);
            if (!why) {
              setRef("");
              setOpen(false);
            }
          }}
        >
          <input
            className="lb-wf-input"
            aria-label={t.palette.nameOf(entryLabel(entry, t))}
            placeholder={kind === "document" ? t.palette.documentPlaceholder : t.palette.memoryPlaceholder}
            value={ref}
            onChange={(e) => setRef(e.target.value)}
            spellCheck={false}
            autoFocus
          />
          <button type="submit" className="lb-wf-btn" disabled={!ref.trim()}>
            {t.palette.place}
          </button>
          {error && <div className="lb-wf-finding lb-wf-finding--error">{error}</div>}
        </form>
      )}
    </div>
  );
}

export function Palette({ onPlace, disabled, onPlaceChannel, channelNames, onPlaceBinding }: PaletteProps) {
  const { t } = useWorkflowI18n();
  const [picking, setPicking] = useState(false);
  const [name, setName] = useState("");
  const pickBox = useDismiss(picking, () => setPicking(false));
  const place = () => {
    if (!onPlaceChannel || !name.trim()) return;
    onPlaceChannel(name.trim());
    setName("");
    setPicking(false);
  };
  return (
    <aside className="lb-wf-palette" aria-label={t.palette.label}>
      {PALETTE_GROUPS.map((group) => (
        <section key={group} className="lb-wf-palette__group" aria-label={t.palette.groups[group]}>
          <h3 className="lb-wf-sr">{t.palette.groups[group]}</h3>
          {entriesInGroup(group).map((entry) =>
            entry.binding ? (
              <BindingPick key={entry.id} entry={entry} disabled={disabled} onPlaceBinding={onPlaceBinding} />
            ) : entry.reference ? (
              <div key={entry.id} className="lb-wf-palette__ref" ref={pickBox}>
                <button
                  type="button"
                  className="lb-wf-palette__item lb-wf-tip"
                  data-tip={picking ? undefined : tip(entry, t, t.palette.referenced)}
                  disabled={disabled || !onPlaceChannel}
                  onClick={() => setPicking((p) => !p)}
                  aria-expanded={picking}
                >
                  <Face entry={entry} />
                </button>
                {picking && onPlaceChannel && (
                  <form
                    className="lb-wf-palette__pick"
                    onSubmit={(e) => {
                      e.preventDefault();
                      place();
                    }}
                  >
                    <input
                      className="lb-wf-input"
                      aria-label={t.palette.channelName}
                      list="lb-wf-channel-names"
                      placeholder={t.palette.existingChannel}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      spellCheck={false}
                      autoFocus
                    />
                    <datalist id="lb-wf-channel-names">
                      {(channelNames ?? []).map((c) => (
                        <option key={c} value={c} />
                      ))}
                    </datalist>
                    <button type="submit" className="lb-wf-btn" disabled={!name.trim()}>
                      {t.palette.place}
                    </button>
                  </form>
                )}
              </div>
            ) : entry.external ? (
              // Not a button: it places nothing. Focusable, so its explanation
              // can be read from the keyboard too.
              <div
                key={entry.id}
                className="lb-wf-palette__item lb-wf-palette__item--external lb-wf-tip"
                data-tip={tip(entry, t, t.palette.referenced)}
                tabIndex={0}
              >
                <Face entry={entry} note={t.palette.referenced} />
              </div>
            ) : (
              <button
                key={entry.id}
                type="button"
                className="lb-wf-palette__item lb-wf-tip"
                data-tip={tip(entry, t)}
                disabled={disabled}
                onClick={() => onPlace(entry)}
              >
                <Face entry={entry} />
              </button>
            ),
          )}
        </section>
      ))}
    </aside>
  );
}

/** An entry's name and hint in the canvas's language; the palette's own
 *  English where the pack gives none. */
function entryLabel(entry: PaletteEntry, t: WorkflowMessages): string {
  return t.palette.entries[entry.id]?.label ?? entry.label;
}

function entryHint(entry: PaletteEntry, t: WorkflowMessages): string {
  return t.palette.entries[entry.id]?.hint ?? entry.hint;
}
