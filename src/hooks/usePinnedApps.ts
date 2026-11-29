import { useCallback, useEffect, useRef, useState } from "react";
import { holdSurfaceLease, type SurfaceItem } from "../chat";
import {
  addPin,
  applySurface,
  closedSurfaceOf,
  exposureReaderOf,
  loadPins,
  removePin,
  savePins,
  type PinnedApp,
} from "../state/pinnedApps";

export interface PinnedApps {
  pins: readonly PinnedApp[];
  pin: (surface: SurfaceItem, conversationId: string, agent?: string) => void;
  unpin: (exposureId: string) => void;
  /** What a chat learned about a page (its onSurface), carried onto its pin. */
  apply: (surface: SurfaceItem) => void;
}

/** The pins stored under `key` (see pinsKey), kept in step with storage. */
export function usePinnedApps(key: string): PinnedApps {
  const [state, setState] = useState(() => ({ key, pins: loadPins(key) as readonly PinnedApp[] }));
  // Another sign-in or runtime is another list.
  const pins = state.key === key ? state.pins : loadPins(key);
  if (state.key !== key) setState({ key, pins });

  const update = useCallback(
    (f: (p: readonly PinnedApp[]) => readonly PinnedApp[]) =>
      setState((s) => {
        const next = f(s.pins);
        if (next === s.pins) return s;
        savePins(s.key, next);
        return { ...s, pins: next };
      }),
    [],
  );
  const pin = useCallback<PinnedApps["pin"]>(
    (surface, conversationId, agent) => update((p) => addPin(p, surface, conversationId, agent, Date.now())),
    [update],
  );
  const unpin = useCallback<PinnedApps["unpin"]>((id) => update((p) => removePin(p, id)), [update]);
  const apply = useCallback<PinnedApps["apply"]>((s) => update((p) => applySurface(p, s)), [update]);
  return { pins, pin, unpin, apply };
}

/** Bring live pins up to date once per list (after a reload or a switch of
 *  sign-in): a page that closed while loomboard was not watching would
 *  otherwise stay "live". `check` answers for the live pins; a failure leaves
 *  them as they were. */
export function useReconcilePins(
  key: string,
  pins: readonly PinnedApp[],
  apply: (s: SurfaceItem) => void,
  check: (live: readonly PinnedApp[]) => Promise<SurfaceItem[]>,
): void {
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (done.current === key) return;
    done.current = key;
    const live = pins.filter((p) => p.state === "live");
    if (live.length === 0) return;
    let cancelled = false;
    check(live).then(
      (found) => {
        if (!cancelled) for (const s of found) apply(s);
      },
      () => {
        // Nothing could be read: the pins keep what they knew.
      },
    );
    return () => {
      cancelled = true;
    };
    // Once per list: later news reaches the pins through the open chat and
    // the pins' leases.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

/** Keep every live pin's page leased while it is pinned (loomcycle RFC HI),
 *  whether or not the app panel is on screen: a pinned app stays open as long
 *  as the user keeps it. Unpinning lets go of the lease. A lease that finds
 *  its page gone closes the pin, with the reason when loomcycle has it. */
export function usePinLeases(client: unknown, pins: readonly PinnedApp[], apply: (s: SurfaceItem) => void): void {
  const held = useRef(new Map<string, () => void>());
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const live = pins.filter((p) => p.state === "live");
  const liveKey = live.map((p) => `${p.exposureId}\u0000${p.kind}`).join("\n");

  useEffect(() => {
    const map = held.current;
    return () => {
      for (const release of map.values()) release();
      map.clear();
    };
  }, [client]);

  useEffect(() => {
    if (!client) return;
    const want = new Map(
      liveKey
        ? liveKey.split("\n").map((s) => {
            const [exposureId, kind] = s.split("\u0000");
            return [exposureId, { exposureId, kind: kind as PinnedApp["kind"] }] as const;
          })
        : [],
    );
    const map = held.current;
    for (const [id, release] of map) {
      if (!want.has(id)) {
        release();
        map.delete(id);
      }
    }
    for (const [id, pin] of want) {
      if (map.has(id)) continue;
      map.set(
        id,
        holdSurfaceLease(client, id, (s) => {
          if (s.status !== "gone") return;
          void closedSurfaceOf(exposureReaderOf(client), pin).then((closed) => applyRef.current(closed));
        }),
      );
    }
  }, [client, liveKey]);
}
