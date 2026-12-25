import { useEffect, useState } from "react";
import { isTerminal, rowPhase, type WalkRunRow } from "./lib/runs";
import { useWorkflowI18n } from "./i18n";

// Stop one member of a walk without ending it (loomcycle 1.192): the member
// parks at the end of its turn and waits for a message, and its walk waits
// with it. Letting it go ends the park: the member finishes on its last answer
// and the walk goes on. Nothing is cancelled either way.
//
// Like the verdict and the pause bar it only sends. That the member is parked
// is read from its row (`awaited: "input"`), never assumed from the click.

export interface HoldBarProps {
  /** A member of the walk. */
  row: WalkRunRow;
  onHold: (runId: string, hold: boolean) => Promise<void>;
  /** Open the canvas's conversation with this member. Absent: no such way. */
  onChat?: (runId: string) => void;
}

/** Whether a row can be held or let go at all: live, and not waiting on a
 *  verdict, which is its own stop with its own controls. */
export function holdable(row: WalkRunRow): boolean {
  return !isTerminal(row.status) && rowPhase(row) !== "held";
}

export function HoldBar({ row, onHold, onChat }: HoldBarProps) {
  const { t } = useWorkflowI18n();
  const parked = row.awaited === "input";
  // Asked to stop, and not parked yet: the turn under way finishes first.
  // Known to this view only; after a reload the button offers to hold again,
  // and asking twice changes nothing.
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (parked) setAsked(false);
  }, [parked]);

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

  if (!holdable(row)) return null;
  return (
    <div className="lb-wf-hold" role="group" aria-label={t.hold.label(row.agent)} data-testid={`hold-${row.runId}`}>
      {parked ? (
        <>
          <span className="lb-wf-runs__meta" role="status">
            {t.hold.parked}
          </span>
          <button type="button" className="lb-wf-btn" title={t.hold.releaseTitle} disabled={busy} onClick={() => void send(false)}>
            {t.hold.release}
          </button>
        </>
      ) : asked ? (
        <>
          <span className="lb-wf-runs__meta" role="status">
            {t.hold.asked}
          </span>
          <button type="button" className="lb-wf-btn" title={t.hold.cancelTitle} disabled={busy} onClick={() => void send(false)}>
            {t.hold.cancel}
          </button>
        </>
      ) : (
        <button type="button" className="lb-wf-btn" title={t.hold.holdTitle} disabled={busy} onClick={() => void send(true)}>
          {t.hold.hold}
        </button>
      )}
      {onChat && (
        <button type="button" className={`lb-wf-btn${parked ? " lb-wf-btn--primary" : ""}`} title={t.chat.openTitle} onClick={() => onChat(row.runId)}>
          {t.chat.open}
        </button>
      )}
      {error && (
        <div className="lb-wf-finding lb-wf-finding--error" role="alert">
          {t.hold.failed(error)}
        </div>
      )}
    </div>
  );
}
