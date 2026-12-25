import { useCallback, useEffect, useRef, useState } from "react";
import type { WalkRunRow } from "./lib/runs";
import type { PauseAnswer, WalkPause, WorkflowDataLayer } from "./types";

// What a parked walk is waiting on, and answering it.
//
// The stream says THAT the walk waits, not on what, so the pause is read. It
// is read again a few times while there is nothing new to show, for two
// reasons. A runtime before loomcycle 1.192 announces the wait before it
// stores the question. And after `release` the walk may pause again so soon that both changes arrive as
// one: the session then never leaves `parked`, and only a read finds the new
// pause.

const RETRY_MS = 500;
const RETRIES = 20;

export interface ParkedWalk {
  pause?: WalkPause;
  /** This pause was answered here; the walk has not moved on yet. */
  sent: boolean;
  busy: boolean;
  error?: string;
  answer: (a: PauseAnswer) => void;
}

export function useWalkPause(
  dataLayer: WorkflowDataLayer,
  runId: string | undefined,
  parked: boolean,
  /** The walk's own row: a new one is a reason to look again. */
  row: WalkRunRow | undefined,
): ParkedWalk {
  const [pause, setPause] = useState<WalkPause>();
  const [sentId, setSentId] = useState<string>();
  const sentRef = useRef<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [round, setRound] = useState(0);
  const { readPause, answerPause } = dataLayer;
  const active = parked && !!runId && !!readPause && !!answerPause;

  // Before the reads below, so a pause of an earlier wait is never shown.
  useEffect(() => {
    if (!active) setPause(undefined);
  }, [active, runId]);
  const pauseId = pause?.id;
  useEffect(() => setError(undefined), [pauseId]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let left = RETRIES;
    const again = () => {
      if (!cancelled && left-- > 0) timer = setTimeout(read, RETRY_MS);
    };
    const read = () => {
      readPause!(runId!)
        .then((p) => {
          if (cancelled) return;
          if (p && p.id !== sentRef.current) setPause(p);
          else again();
        })
        .catch((e) => {
          console.warn("[canvas] reading the walk's pause failed:", e);
          again();
        });
    };
    read();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // `dataLayer`, not its methods: a host may build them per access.
  }, [dataLayer, active, runId, row, round]);

  const answer = useCallback(
    async (a: PauseAnswer) => {
      if (!runId || !pauseId || !dataLayer.answerPause) return;
      setBusy(true);
      setError(undefined);
      try {
        await dataLayer.answerPause(runId, pauseId, a);
        sentRef.current = pauseId;
        setSentId(pauseId);
        setRound((n) => n + 1);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    },
    [dataLayer, runId, pauseId],
  );

  return { pause: active ? pause : undefined, sent: !!pauseId && pauseId === sentId, busy, error, answer: (a) => void answer(a) };
}
