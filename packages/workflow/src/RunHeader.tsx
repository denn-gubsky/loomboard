import { useEffect, useState } from "react";
import type { WalkView } from "./lib/runs";
import { statusLabel, type SessionState } from "./lib/session";
import { formatDuration, isWalkLive, traceOf } from "./lib/trace";
import { useWorkflowI18n } from "./i18n";

export interface RunHeaderProps {
  session: SessionState;
  /** The walk being watched, once its rows arrive. */
  walk?: WalkView;
  /** The states the walk is in now, in the order the graph declares them. */
  active?: readonly string[];
  /** The clock, for a test. */
  now?: number;
}

/** Where the session is, at the end of the toolbar: its status, and for a walk
 *  how long it has run, which state it is in, and its id. The trace below the
 *  graph says the same in detail and can be closed; this stays. */
export function RunHeader({ session, walk, active, now }: RunHeaderProps) {
  const { t } = useWorkflowI18n();
  const live = walk !== undefined && isWalkLive(walk);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!live || now !== undefined) return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [live, now]);
  const bounds = walk ? traceOf(walk, now ?? Date.now()).bounds : undefined;

  return (
    <>
      <span className={`lb-wf-phase lb-wf-phase--${session.phase}`}>
        <span className="lb-wf-phase__dot" aria-hidden="true" />
        {statusLabel(session, t)}
      </span>
      {bounds && (
        <span className="lb-wf-run-fact" data-testid="run-elapsed">
          {formatDuration(bounds.end - bounds.start, t)}
        </span>
      )}
      {active && active.length > 0 && (
        <span className="lb-wf-run-fact lb-wf-run-fact--now" data-testid="run-now" title={active.join(", ")}>
          {t.node.now(active.join(", "))}
        </span>
      )}
      {/* The walk's id follows the session, not a one-shot notice: a notice
          set at start said "Running" long after the walk had failed. */}
      {session.runId && (
        <code className="lb-wf-walk-id" data-testid="walk-id" title={session.runId}>
          {session.runId}
        </code>
      )}
    </>
  );
}
