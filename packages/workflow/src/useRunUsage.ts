import { useEffect, useRef, useState } from "react";
import { isTerminal, type WalkView } from "./lib/runs";
import type { RunUsage } from "./RunTrace";
import type { WorkflowDataLayer } from "./types";

// What each finished run of the walk spent, for the run trace. The walk's rows
// carry no tokens, so each run is read — once, when it has ended (a live run's
// count would be stale at once), and only while the trace is on screen.

/** A finished walk can hold a hundred runs; they are not all asked for at once. */
const MAX_READS = 4;
const NONE: ReadonlyMap<string, RunUsage> = new Map();

/** One walk's reads. Replaced with the walk, so a late answer for the last one
 *  finds itself out of date. */
interface Reads {
  walkRunId: string;
  asked: Set<string>;
  queue: string[];
  inFlight: number;
  warned: boolean;
  paused: boolean;
}

export function useRunUsage(dataLayer: WorkflowDataLayer, walk: WalkView | undefined, on: boolean): ReadonlyMap<string, RunUsage> {
  const [usage, setUsage] = useState<{ walkRunId: string; byRun: ReadonlyMap<string, RunUsage> }>();
  const current = useRef<Reads | undefined>(undefined);

  useEffect(() => {
    if (current.current?.walkRunId !== walk?.walkRunId) {
      current.current = walk && { walkRunId: walk.walkRunId, asked: new Set(), queue: [], inFlight: 0, warned: false, paused: false };
    }
    const reads = current.current;
    if (!walk || !reads) return;
    reads.paused = !on || !dataLayer.readRun;
    if (reads.paused) return;
    for (const r of walk.members.values()) {
      if (!isTerminal(r.status) || reads.asked.has(r.runId)) continue;
      reads.asked.add(r.runId);
      reads.queue.push(r.runId);
    }
    const read = async (runId: string) => {
      try {
        const { inputTokens, outputTokens } = await dataLayer.readRun!(runId);
        if (current.current !== reads || (inputTokens === undefined && outputTokens === undefined)) return;
        setUsage((u) => ({
          walkRunId: reads.walkRunId,
          byRun: new Map(u?.walkRunId === reads.walkRunId ? u.byRun : NONE).set(runId, { inputTokens, outputTokens }),
        }));
      } catch (e) {
        // Tokens are a nicety: the trace says how many runs its count covers.
        if (!reads.warned) console.warn("[canvas] reading a run's tokens failed:", e);
        reads.warned = true;
      } finally {
        reads.inFlight--;
        next();
      }
    };
    const next = () => {
      while (current.current === reads && !reads.paused && reads.inFlight < MAX_READS && reads.queue.length) {
        reads.inFlight++;
        void read(reads.queue.shift()!);
      }
    };
    next();
  }, [dataLayer, walk, on]);

  // Nothing more is asked for once the canvas is gone.
  useEffect(
    () => () => {
      current.current = undefined;
    },
    [],
  );

  return usage && usage.walkRunId === walk?.walkRunId ? usage.byRun : NONE;
}
