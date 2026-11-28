import { useCallback, useEffect, useRef, useState } from "react";
import type { SurfaceItem } from "../chat";
import {
  addPin,
  applySurface,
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

/** Bring live pins up to date from their chats' transcripts, once per list.
 *  A page closed by an idle sweep or by its run's end is written to the
 *  transcript only, so a pin restored after a reload would otherwise stay
 *  "live" until its chat is opened again. `surfacesOf(conversationId)` reads
 *  one chat's pages; a chat it cannot read is skipped. */
export function useReconcilePins(
  key: string,
  pins: readonly PinnedApp[],
  apply: (s: SurfaceItem) => void,
  surfacesOf: (conversationId: string) => Promise<SurfaceItem[] | null>,
): void {
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (done.current === key) return;
    done.current = key;
    const chats = Array.from(new Set(pins.filter((p) => p.state === "live").map((p) => p.conversationId)));
    let cancelled = false;
    for (const id of chats) {
      surfacesOf(id)
        .then((found) => {
          if (!cancelled) for (const s of found ?? []) apply(s);
        })
        .catch(() => {
          // The chat's session is gone or unreadable: the pin keeps what it knew.
        });
    }
    return () => {
      cancelled = true;
    };
    // Once per list: later news reaches the pins through the open chat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
