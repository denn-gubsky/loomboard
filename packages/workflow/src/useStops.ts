import { useCallback, useEffect, useRef, useState } from "react";
import { toggleArmed, type BreakPhase } from "./lib/breakpoints";
import { isLive, type SessionEvent, type SessionState } from "./lib/session";
import type { WorkflowDataLayer } from "./types";

// Arming and disarming stops (RFC CZ C6). The set lives in the session.
//
// With no walk live a change is only that set, sent with the next start. On a
// live walk the RUNTIME holds the set: a change is a request, and what it
// answers with is the new set. So a refused change leaves the set on screen as
// the runtime still has it.

export interface Stops {
  /** A change is on its way to a live walk. */
  saving: boolean;
  toggle: (state: string, phase: BreakPhase) => void;
  clear: () => void;
}

export function useStops(
  dataLayer: WorkflowDataLayer,
  session: SessionState,
  dispatch: (e: SessionEvent) => void,
  onError: (e: unknown | undefined) => void,
): Stops {
  const [saving, setSaving] = useState(false);
  // Counts the changes made here, so an older read cannot undo a newer one.
  const changes = useRef(0);
  const { runId } = session;
  const runNow = useRef(runId);
  runNow.current = runId;

  // What the walk really holds, once: a start answered with an earlier walk
  // (deduplicated) may hold other stops than the ones this start sent.
  useEffect(() => {
    if (!runId || !dataLayer.setBreakpoints || !dataLayer.getBreakpoints) return;
    let cancelled = false;
    const at = changes.current;
    dataLayer
      .getBreakpoints(runId)
      .then(({ armed }) => {
        if (!cancelled && changes.current === at) dispatch({ t: "armed", armed });
      })
      // A short walk may already be over. The set sent with the start stands.
      .catch((e) => console.warn("[canvas] reading the walk's stops failed:", e));
    return () => {
      cancelled = true;
    };
  }, [dataLayer, runId, dispatch]);

  const live = isLive(session);
  const apply = useCallback(
    async (next: string[]) => {
      changes.current++;
      if (!live || !runId) {
        dispatch({ t: "armed", armed: next });
        return;
      }
      if (!dataLayer.setBreakpoints) return;
      setSaving(true);
      onError(undefined);
      try {
        const { armed } = await dataLayer.setBreakpoints(runId, next);
        // Not over the set of a walk started since.
        if (runNow.current === runId) dispatch({ t: "armed", armed });
      } catch (e) {
        onError(e);
      } finally {
        setSaving(false);
      }
    },
    [dataLayer, live, runId, dispatch, onError],
  );

  const { armed } = session;
  const toggle = useCallback((state: string, phase: BreakPhase) => void apply(toggleArmed(armed, state, phase)), [apply, armed]);
  const clear = useCallback(() => void apply([]), [apply]);
  return { saving, toggle, clear };
}
