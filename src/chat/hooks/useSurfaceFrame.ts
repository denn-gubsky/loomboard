import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { frameApiOf, frameUrl, frameValidUntil } from "../lib/surfaceFrame";
import { leaseApiOf, surfaceLeases, type LeaseState } from "../lib/surfaceLeases";
import type { SurfaceItem } from "../lib/eventReducer";

/** What a page frame needs from its host: a client to mint frames and lease
 *  pages with, and the address frames load from. */
export interface SurfaceHost {
  client: unknown;
  /** The runtime's address for frames; "" loads them same-origin. */
  frameBase: string;
  /** Told when a frame finds its page closed before the stream said so (an
   *  idle close reaches only the transcript). */
  onClosed?: (surface: SurfaceItem) => void;
}

// Provided by <Chat>; null outside one, and a page card then names its page
// without showing it.
export const SurfaceHostContext = createContext<SurfaceHost | null>(null);

export function useSurfaceHost(): SurfaceHost | null {
  return useContext(SurfaceHostContext);
}

/** Whether this host can show pages: its client has the frame and lease calls. */
export function canFrame(host: SurfaceHost | null): host is SurfaceHost {
  return !!host && !!frameApiOf(host.client) && !!leaseApiOf(host.client);
}

export type FrameView =
  | { status: "loading" }
  | { status: "ready"; src: string; expired: boolean }
  /** The server has no key to sign frames with (503 frame_unavailable). */
  | { status: "unavailable" }
  /** The page is closed or unknown. */
  | { status: "gone"; closedReason?: string }
  | { status: "error" };

type Minted =
  | { status: "loading" }
  | { status: "ready"; src: string; until?: number }
  | { status: "unavailable" }
  | { status: "gone" }
  | { status: "error" };

/** Show page `id`: hold its lease while mounted and mint a frame for it.
 *  `reload` mints again, for a frame whose address expired. `onClosed` hears
 *  once that the page turned out closed, with the reason when the server
 *  still knows it. */
export function useSurfaceFrame(
  host: SurfaceHost,
  id: string,
  onClosed?: (reason: string | undefined) => void,
): { view: FrameView; reload: () => void } {
  const [lease, setLease] = useState<LeaseState>({ status: "pending" });
  const [minted, setMinted] = useState<Minted>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [closedReason, setClosedReason] = useState<string>();

  useEffect(() => {
    const api = leaseApiOf(host.client);
    if (!api) return;
    return surfaceLeases.hold(id, api, setLease);
  }, [host.client, id]);

  useEffect(() => {
    const api = frameApiOf(host.client);
    if (!api) return;
    let live = true;
    setMinted({ status: "loading" });
    api.exposureFrame(id).then(
      (f) => {
        if (!live) return;
        const src = frameUrl(host.frameBase, f.frame_path);
        const until = Date.parse(f.expires_at);
        setNow(Date.now());
        setMinted(src ? { status: "ready", src, until: Number.isNaN(until) ? undefined : until } : { status: "error" });
      },
      (err: unknown) => {
        if (!live) return;
        const status = (err as { status?: number } | null)?.status;
        setMinted({ status: status === 404 ? "gone" : status === 503 ? "unavailable" : "error" });
      },
    );
    return () => {
      live = false;
    };
  }, [host.client, host.frameBase, id, attempt]);

  const gone = minted.status === "gone" || lease.status === "gone";

  // Ask once why it closed; the server keeps a closed page's reason a day.
  useEffect(() => {
    if (!gone) return;
    const api = frameApiOf(host.client);
    let live = true;
    const done = (reason: string | undefined) => {
      if (!live) return;
      setClosedReason(reason);
      onClosed?.(reason);
    };
    if (api?.getExposure) {
      api.getExposure(id).then(
        (s) => done(s.state === "closed" ? s.closed_reason : undefined),
        () => done(undefined),
      );
    } else {
      done(undefined);
    }
    return () => {
      live = false;
    };
    // onClosed is the caller's; asking again when it changes would repeat the news.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone, host.client, id]);

  // Wake when the frame's address runs out, unless a renewed lease carries it on.
  const until =
    minted.status === "ready"
      ? frameValidUntil(minted.until, lease.status === "held" ? lease.until : undefined)
      : undefined;
  useEffect(() => {
    if (until === undefined) return;
    // An end that passed between the answer and this effect (a busy main
    // thread) wakes at once rather than never.
    const left = Math.max(0, until - Date.now());
    const t = setTimeout(() => setNow(Date.now()), Math.min(left + 50, 2 ** 31 - 1));
    return () => clearTimeout(t);
  }, [until]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  let view: FrameView;
  if (gone) view = { status: "gone", closedReason };
  else if (minted.status === "ready") view = { status: "ready", src: minted.src, expired: until !== undefined && now >= until };
  else view = minted;
  return { view, reload };
}
