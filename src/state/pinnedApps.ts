import type { SurfaceItem } from "../chat";
import { en, type AppMessages } from "../i18n/en";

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
  /** A FluidUI surface (RFC HM): its frame speaks the host channel. */
  fluid?: boolean;
  /** Its workspace is lost and the page kept, when last told. */
  paused?: boolean;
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
    const { paused: _was, ...cur } = pins[i];
    next[i] = { ...cur, ...fields };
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
  const { paused: _was, ...base } = cur;
  // Paused only while the chat says so: a resume drops the field.
  const merged: PinnedApp = { ...base, ...fromSurface(surface) };
  if (cur.state === "closed") {
    merged.state = "closed";
    merged.closedReason = cur.closedReason ?? merged.closedReason;
  }
  if (
    merged.state === cur.state &&
    merged.closedReason === cur.closedReason &&
    merged.paused === cur.paused &&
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
    ...(s.fluid && { fluid: true }),
    ...(s.paused && s.state === "live" && { paused: true }),
  };
}

/** A page's state as loomcycle reports it (`GET /v1/workspaces/exposures`,
 *  RFC HI), as the subset the pins read. */
export interface ExposureStateLike {
  exposure_id: string;
  state: string;
  title?: string;
  kind?: string;
  workspace?: string;
  expires_at?: string;
  closed_reason?: string;
}

/** The surface item a reported page state amounts to. */
export function surfaceFromExposure(e: ExposureStateLike): SurfaceItem {
  return {
    exposureId: e.exposure_id,
    kind: e.kind === "panel" ? "panel" : "page",
    state: e.state === "closed" ? "closed" : "live",
    ...(e.title && { title: e.title }),
    ...(e.workspace && { workspace: e.workspace }),
    ...(e.expires_at && { expiresAt: e.expires_at }),
    ...(e.closed_reason && { closedReason: e.closed_reason }),
  };
}

/** The exposure calls of a client (1.174.0+), or null when it predates them. */
export interface ExposureReader {
  listExposures(): Promise<ExposureStateLike[]>;
  getExposure(id: string): Promise<ExposureStateLike>;
}

export function exposureReaderOf(client: unknown): ExposureReader | null {
  const c = client as Partial<ExposureReader> | null;
  return c && typeof c.listExposures === "function" && typeof c.getExposure === "function"
    ? (c as ExposureReader)
    : null;
}

/** What loomcycle says of these pins now: the caller's live pages in one
 *  call, and each pin missing from them asked after on its own (a closed page
 *  is kept a day, with its reason). A page loomcycle does not know at all is
 *  closed, reason unknown. Throws when the list cannot be read (a server
 *  before 1.174.0), for the caller to fall back. */
export async function checkPinsByExposures(reader: ExposureReader, pins: readonly PinnedApp[]): Promise<SurfaceItem[]> {
  const listed = new Map((await reader.listExposures()).map((e) => [e.exposure_id, e]));
  return Promise.all(
    pins.map(async (p): Promise<SurfaceItem> => {
      const live = listed.get(p.exposureId);
      if (live) return surfaceFromExposure(live);
      return closedSurfaceOf(reader, p);
    }),
  );
}

/** Page `pin` as loomcycle reports it once it is thought gone: its state
 *  with the reason it closed, or closed with no reason when loomcycle no
 *  longer knows it (closed over a day ago) or cannot be asked. */
export async function closedSurfaceOf(
  reader: Pick<ExposureReader, "getExposure"> | null,
  pin: Pick<PinnedApp, "exposureId" | "kind">,
): Promise<SurfaceItem> {
  const closed: SurfaceItem = { exposureId: pin.exposureId, kind: pin.kind, state: "closed" };
  if (!reader) return closed;
  try {
    return surfaceFromExposure(await reader.getExposure(pin.exposureId));
  } catch {
    return closed;
  }
}

/** The pins' pages as their chats' transcripts last left them, for a server
 *  before 1.174.0: a close made outside a tool call reaches only the
 *  transcript. A chat that cannot be read is skipped. */
export async function checkPinsByTranscripts(
  pins: readonly PinnedApp[],
  surfacesOf: (conversationId: string) => Promise<SurfaceItem[] | null>,
): Promise<SurfaceItem[]> {
  const chats = Array.from(new Set(pins.map((p) => p.conversationId)));
  const found = await Promise.all(chats.map((id) => surfacesOf(id).catch(() => null)));
  return found.flatMap((list) => list ?? []);
}

/** When a live pin's page would close for want of use, in words. Without a
 *  lease (loomcycle RFC HI) nothing keeps it open, so the time is honest. */
export function describePinDeadline(
  pin: Pick<PinnedApp, "state" | "expiresAt">,
  now: number,
  t: AppMessages = en,
  locale?: string,
): string | null {
  if (pin.state !== "live" || !pin.expiresAt) return null;
  const at = Date.parse(pin.expiresAt);
  if (Number.isNaN(at)) return null;
  const time = new Date(at).toLocaleTimeString(locale ? [locale] : [], { hour: "2-digit", minute: "2-digit" });
  return at > now ? t.apps.closesAt(time) : t.apps.deadlinePassed(time);
}
