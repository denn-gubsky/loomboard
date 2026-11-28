import type { SurfaceItem } from "../chat";

// Workspace pages the user pinned to the app panel beside the chat (workspace
// apps plan, D2). An exposure id names one user's page on one runtime, so the
// pins are kept per runtime address and principal: another sign-in never sees
// them. The list holds names and ids only, never a credential or a frame path.

export interface PinnedApp {
  exposureId: string;
  title?: string;
  kind: SurfaceItem["kind"];
  workspace?: string;
  /** The loomboard conversation that published it, for "open the chat". */
  conversationId: string;
  agent?: string;
  pinnedAt: number;
  state: SurfaceItem["state"];
  closedReason?: string;
  /** The idle deadline when last told (RFC 3339). */
  expiresAt?: string;
}

const PREFIX = "loomboard.pinnedApps";

/** The storage key for one runtime and principal. */
export function pinsKey(baseUrl: string, principal: { tenant_id?: string; subject?: string } | null): string {
  const who = principal ? `${principal.tenant_id ?? ""}/${principal.subject ?? ""}` : "";
  return `${PREFIX}:${baseUrl.replace(/\/+$/, "")}|${who}`;
}

export function loadPins(key: string): PinnedApp[] {
  try {
    const raw = localStorage.getItem(key);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list)
      ? list.filter(
          (p): p is PinnedApp =>
            !!p && typeof p === "object" && typeof p.exposureId === "string" && typeof p.conversationId === "string",
        )
      : [];
  } catch {
    return [];
  }
}

export function savePins(key: string, pins: readonly PinnedApp[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(pins));
  } catch {
    // storage blocked: the pins last for this session only
  }
}

/** Pin a page, or refresh it in place if it is pinned already (its order and
 *  pinnedAt kept). New pins go last, so tabs keep the order they were pinned. */
export function addPin(
  pins: readonly PinnedApp[],
  surface: SurfaceItem,
  conversationId: string,
  agent: string | undefined,
  now: number,
): PinnedApp[] {
  const fields = fromSurface(surface);
  const i = pins.findIndex((p) => p.exposureId === surface.exposureId);
  if (i >= 0) {
    const next = pins.slice();
    next[i] = { ...pins[i], ...fields };
    return next;
  }
  return [...pins, { ...fields, conversationId, ...(agent && { agent }), pinnedAt: now }];
}

export function removePin(pins: readonly PinnedApp[], exposureId: string): PinnedApp[] {
  return pins.filter((p) => p.exposureId !== exposureId);
}

/** Carry what a chat learned about a page onto its pin. A page that is not
 *  pinned is left alone; the same list comes back when nothing changed, so a
 *  caller can skip saving. A close is final: a later "live" never reopens. */
export function applySurface(pins: readonly PinnedApp[], surface: SurfaceItem): readonly PinnedApp[] {
  const i = pins.findIndex((p) => p.exposureId === surface.exposureId);
  if (i < 0) return pins;
  const cur = pins[i];
  const merged: PinnedApp = { ...cur, ...fromSurface(surface) };
  if (cur.state === "closed") {
    merged.state = "closed";
    merged.closedReason = cur.closedReason ?? merged.closedReason;
  }
  if (
    merged.state === cur.state &&
    merged.closedReason === cur.closedReason &&
    merged.title === cur.title &&
    merged.expiresAt === cur.expiresAt &&
    merged.workspace === cur.workspace
  ) {
    return pins;
  }
  const next = pins.slice();
  next[i] = merged;
  return next;
}

function fromSurface(s: SurfaceItem): Omit<PinnedApp, "conversationId" | "agent" | "pinnedAt"> {
  return {
    exposureId: s.exposureId,
    kind: s.kind,
    state: s.state,
    ...(s.title !== undefined && { title: s.title }),
    ...(s.workspace !== undefined && { workspace: s.workspace }),
    ...(s.closedReason !== undefined && { closedReason: s.closedReason }),
    ...(s.expiresAt !== undefined && { expiresAt: s.expiresAt }),
  };
}

/** When a live pin's page would close for want of use, in words. Without a
 *  lease (loomcycle RFC HI) nothing keeps it open, so the time is honest. */
export function describePinDeadline(pin: Pick<PinnedApp, "state" | "expiresAt">, now: number): string | null {
  if (pin.state !== "live" || !pin.expiresAt) return null;
  const at = Date.parse(pin.expiresAt);
  if (Number.isNaN(at)) return null;
  const time = new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return at > now ? `Closes at ${time} unless it is used.` : `Its idle deadline passed at ${time}; it may have closed.`;
}
