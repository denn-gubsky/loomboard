import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { MessageSquare, Pause, Play, Square, Undo2, type LucideIcon } from "lucide-react";
import { isTerminal, rowPhase, type WalkRunRow } from "./lib/runs";
import { useWorkflowI18n } from "./i18n";

// Stop one member of a walk without ending it (loomcycle 1.192): the member
// parks at the end of its turn and waits for a message, and its walk waits
// with it. Letting it go ends the park: the member finishes on its last answer
// and the walk goes on. Nothing is cancelled either way.
//
// Like the verdict and the pause bar it only sends. That the member is parked
// is read from its row (`awaited: "input"`), never assumed from the click.

/** Which members were asked to stop, shared by every bar under one canvas: a
 *  member's card and its conversation show the same. Without it each bar
 *  knows only its own clicks. */
export interface HoldAsked {
  asked: ReadonlySet<string>;
  mark: (runId: string, asked: boolean) => void;
}
export const HoldAskedContext = createContext<HoldAsked | undefined>(undefined);

export interface HoldBarProps {
  /** A member of the walk. */
  row: WalkRunRow;
  onHold: (runId: string, hold: boolean) => Promise<void>;
  /** Open the canvas's conversation with this member. Absent: no such way. */
  onChat?: (runId: string) => void;
  /** Cut off the turn under way, once the member was asked to stop. Absent:
   *  the member can only be waited for. */
  onStop?: (runId: string) => Promise<void>;
  /** On a node's card: a word per button, the long wording in its tooltip. */
  compact?: boolean;
}

/** Whether a row can be held or let go at all: live, and not waiting on a
 *  verdict, which is its own stop with its own controls. */
export function holdable(row: WalkRunRow): boolean {
  return !isTerminal(row.status) && rowPhase(row) !== "held";
}

export function HoldBar({ row, onHold, onChat, onStop, compact }: HoldBarProps) {
  const { t } = useWorkflowI18n();
  const parked = row.awaited === "input";
  // Asked to stop, and not parked yet: the turn under way finishes first.
  // Known to this view only; after a reload the button offers to hold again,
  // and asking twice changes nothing.
  const shared = useContext(HoldAskedContext);
  const [own, setOwn] = useState(false);
  const asked = shared ? shared.asked.has(row.runId) : own;
  const mark = shared?.mark;
  const runId = row.runId;
  const setAsked = (on: boolean) => (mark ? mark(runId, on) : setOwn(on));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!parked) return;
    if (mark) mark(runId, false);
    else setOwn(false);
  }, [parked, mark, runId]);

  const send = async (hold: boolean) => {
    setBusy(true);
    setError(undefined);
    try {
      await onHold(row.runId, hold);
      setAsked(hold && !parked);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await onStop!(row.runId);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // On a card a button is its icon: the word is its name for a screen reader
  // and the start of its tooltip, which goes on to say what it does.
  const face = (Icon: LucideIcon, word: string, title: string, primary = false): { className: string; title: string; "aria-label"?: string; children: ReactNode } =>
    compact
      ? { className: `lb-wf-btn lb-wf-btn--icon lb-wf-hold__icon${primary ? " lb-wf-btn--primary" : ""}`, title: `${word}. ${title}`, "aria-label": word, children: <Icon size={13} aria-hidden /> }
      : { className: `lb-wf-btn${primary ? " lb-wf-btn--primary" : ""}`, title, children: word };

  if (!holdable(row)) return null;
  return (
    <div className={`lb-wf-hold${compact ? " lb-wf-hold--compact" : ""}`} role="group" aria-label={t.hold.label(row.agent)} data-testid={`hold-${row.runId}`}>
      {parked ? (
        <>
          <span className="lb-wf-runs__meta" role="status" title={compact ? t.hold.parked : undefined}>
            {compact ? t.hold.paused : t.hold.parked}
          </span>
          <button type="button" {...face(Play, t.hold.release, t.hold.releaseTitle)} disabled={busy} onClick={() => void send(false)} />
        </>
      ) : asked ? (
        <>
          <span className="lb-wf-runs__meta" role="status" title={compact ? t.hold.asked : undefined}>
            {compact ? t.hold.pausing : t.hold.asked}
          </span>
          <button type="button" {...face(Undo2, compact ? t.hold.keep : t.hold.cancel, t.hold.cancelTitle)} disabled={busy} onClick={() => void send(false)} />
          {onStop && <button type="button" {...face(Square, t.hold.stopNow, t.hold.stopNowTitle)} disabled={busy} onClick={() => void stop()} />}
        </>
      ) : (
        <button type="button" {...face(Pause, compact ? t.hold.pause : t.hold.hold, t.hold.holdTitle)} disabled={busy} onClick={() => void send(true)} />
      )}
      {onChat && (
        <button type="button" {...face(MessageSquare, t.chat.open, t.chat.openTitle, parked)} onClick={() => onChat(row.runId)} />
      )}
      {error && (
        <div className="lb-wf-finding lb-wf-finding--error" role="alert">
          {t.hold.failed(error)}
        </div>
      )}
    </div>
  );
}
