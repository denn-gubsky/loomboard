// Shared and kept FluidUI surfaces (loomcycle RFC IH): the live pages other
// people of the tenant shared with this user, and this user's own persistent
// pages, which outlive the run that drew them. loomboard's plan:
// /loomboard/plans/shared-surfaces.
//
// The calls arrive in @loomcycle/client 1.188.0 (loomcycle #3592). Their
// shapes are declared here, as that client writes them, until the pinned
// client carries them: a client without them is detected and the view says
// so. The client before 1.188 has `listExposures` too, but it ignores
// `shared` and `persistent` and lists the user's own pages, which must never
// be shown as someone else's: hence `leaveExposure` as the marker, and the
// row checks below for a server that ignores the query.

export type MemberRole = "participant" | "viewer";
export type OnEvent = "queue" | "start";

/** A page's state as `GET /v1/workspaces/exposures` answers it, with the
 *  fields the shared and persistent listings add. */
export interface ExposureRow {
  exposure_id: string;
  state: string;
  title?: string;
  kind?: string;
  expires_at?: string;
  closed_reason?: string;
  /** Shared listing: the caller's role. */
  role?: string;
  /** Shared listing: the owner's subject. */
  owner?: string;
  /** Shared listing: the agent that opened it. */
  agent?: string;
  /** Persistent listing: `run` while a run holds it, `parked` while none does. */
  owner_state?: string;
  /** Persistent listing: what a member's event does while parked. */
  on_event?: string;
  /** Persistent listing: when it parked (RFC 3339). */
  parked_since?: string;
  /** Persistent listing: events waiting for the run that adopts it. */
  queued_events?: number;
}

/** One member entry of a surface. A run the owning agent added is listed too. */
export interface MemberEntry {
  kind: "user" | "group" | "run";
  id: string;
  role?: MemberRole;
  expires_at?: string;
}

/** An entry to add: a user or a group of the caller's tenant. */
export interface MemberInput {
  kind: "user" | "group";
  id: string;
  role: MemberRole;
}

/** One entry of a share's answer: written, or refused with why. */
export interface MemberOutcome {
  kind: string;
  id: string;
  role: string;
  status: "added" | "refused";
  error?: string;
}

export interface PersistResult {
  exposure_id: string;
  persist: boolean;
  state: string;
  closed_reason?: string;
  on_event?: string;
}

/** The RFC IH calls of a client (1.188.0+). */
export interface SurfacesApi {
  listExposures(opts: { shared?: boolean; persistent?: boolean }): Promise<ExposureRow[]>;
  exposureMembers(id: string): Promise<{ exposure_id: string; members: MemberEntry[] }>;
  setExposureMembers(
    id: string,
    members: MemberInput[],
    opts?: { mode?: "add" | "replace" },
  ): Promise<{ exposure_id: string; members: MemberOutcome[] }>;
  removeExposureMembers(id: string, members: { kind: string; id: string }[] | "all"): Promise<unknown>;
  leaveExposure(id: string): Promise<unknown>;
  closeExposure(id: string): Promise<unknown>;
  updateExposurePersist(id: string, update: { on_event: OnEvent } | { persist: false }): Promise<PersistResult>;
}

const CALLS = [
  "listExposures",
  "exposureMembers",
  "setExposureMembers",
  "removeExposureMembers",
  "leaveExposure",
  "closeExposure",
  "updateExposurePersist",
] as const;

/** The client's RFC IH calls, or null when it predates them. */
export function surfacesApiOf(client: unknown): SurfacesApi | null {
  const c = client as Record<string, unknown> | null;
  return c && CALLS.every((k) => typeof c[k] === "function") ? (c as unknown as SurfacesApi) : null;
}

/** A live surface another person shared with this user. */
export interface SharedSurface {
  exposureId: string;
  title?: string;
  owner: string;
  role: MemberRole;
  agent?: string;
  expiresAt?: string;
}

/** The shared listing's rows. A row without an owner or a member's role is
 *  the user's own page, from a server that ignored `shared`: left out. */
export function sharedSurfaces(rows: readonly ExposureRow[]): SharedSurface[] {
  const out: SharedSurface[] = [];
  for (const r of rows) {
    if (r.state !== "live" || !r.owner || (r.role !== "participant" && r.role !== "viewer")) continue;
    out.push({
      exposureId: r.exposure_id,
      owner: r.owner,
      role: r.role,
      ...(r.title && { title: r.title }),
      ...(r.agent && { agent: r.agent }),
      ...(r.expires_at && { expiresAt: r.expires_at }),
    });
  }
  return out;
}

/** One of this user's own persistent surfaces. */
export interface KeptSurface {
  exposureId: string;
  title?: string;
  /** Held by a run, or parked with no run. */
  ownerState: "run" | "parked";
  onEvent: OnEvent;
  parkedSince?: string;
  queuedEvents?: number;
  expiresAt?: string;
}

/** The persistent listing's rows. A row without `owner_state` comes from a
 *  server that ignored `persistent`: left out. */
export function keptSurfaces(rows: readonly ExposureRow[]): KeptSurface[] {
  const out: KeptSurface[] = [];
  for (const r of rows) {
    if (r.state !== "live" || (r.owner_state !== "run" && r.owner_state !== "parked")) continue;
    out.push({
      exposureId: r.exposure_id,
      ownerState: r.owner_state,
      onEvent: r.on_event === "start" ? "start" : "queue",
      ...(r.title && { title: r.title }),
      ...(r.parked_since && { parkedSince: r.parked_since }),
      ...(typeof r.queued_events === "number" && { queuedEvents: r.queued_events }),
      ...(r.expires_at && { expiresAt: r.expires_at }),
    });
  }
  return out;
}

/** A member id as typed, trimmed; null when it cannot name a user or a group
 *  (empty, a reserved `_` id such as `_person:`, a wildcard or whitespace
 *  inside). The server checks again and answers each entry. */
export function memberId(raw: string): string | null {
  const id = raw.trim();
  if (!id || id.startsWith("_") || id.includes("*") || /\s/.test(id)) return null;
  return id;
}
