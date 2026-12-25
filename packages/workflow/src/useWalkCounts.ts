import { useEffect, useState } from "react";
import type { WalkView } from "./lib/runs";
import type { WalkCounts, WorkflowDataLayer } from "./types";

// Where a walk's loops stand (loomcycle 1.192): read from the walk's own run,
// and read again when the walk's view changes, because the stream the canvas follows
// carries the runs and not the counts. Several rows arrive together when a
// state starts, so the read waits a moment for them.

const SETTLE_MS = 400;

export function useWalkCounts(dataLayer: WorkflowDataLayer, runId: string | undefined, walk: WalkView | undefined): WalkCounts | undefined {
  const [counts, setCounts] = useState<{ runId: string; counts: WalkCounts }>();
  const can = !!dataLayer.readWalkCounts;
  useEffect(() => {
    if (!runId || !can) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      dataLayer.readWalkCounts!(runId)
        .then((c) => {
          if (!cancelled && c) setCounts({ runId, counts: c });
        })
        // The graph is whole without the counts.
        .catch((e) => console.warn("[canvas] reading the walk's counts failed:", e));
    }, SETTLE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // `dataLayer`, not its method: a host may build it per access.
  }, [dataLayer, can, runId, walk]);
  return counts && counts.runId === runId ? counts.counts : undefined;
}
