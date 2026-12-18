// Shared and kept FluidUI surfaces (loomcycle RFC IH): the live pages other
// people of the tenant shared with this user, and this user's own persistent
// pages, which outlive the run that drew them. loomboard's plan:
// /loomboard/plans/shared-surfaces. The calls are @loomcycle/client 1.188.0's.
//
// A server before RFC IH ignores `shared` and `persistent` and lists the
// user's own pages, which must never be shown as someone else's: the row
// checks below leave such rows out.

import type { ExposureMemberRole, ExposurePersistOnEvent, ExposureState, LoomcycleClient } from "@loomcycle/client";

/** The client calls the Pages view uses; a test passes a fake. */
export type SurfacesApi = Pick<
  LoomcycleClient,
  | "listExposures"
  | "exposureMembers"
  | "setExposureMembers"
  | "removeExposureMembers"
  | "leaveExposure"
  | "closeExposure"
  | "updateExposurePersist"
>;

/** A live surface another person shared with this user. */
export interface SharedSurface {
  exposureId: string;
  title?: string;
  owner: string;
  role: ExposureMemberRole;
  agent?: string;
  expiresAt?: string;
}

/** The shared listing's rows. A row without an owner or a member's role is
 *  the user's own page, from a server that ignored `shared`: left out. */
export function sharedSurfaces(rows: readonly ExposureState[]): SharedSurface[] {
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
  onEvent: ExposurePersistOnEvent;
  parkedSince?: string;
  queuedEvents?: number;
  expiresAt?: string;
  /** With `onEvent` start: set when a member's event would NOT start the
   *  agent now (`stale`), or could not be checked (`unknown`). */
  starterState?: "stale" | "unknown";
  /** Why, as the server names it (`no_starter`, `owner_token_gone`, …). */
  starterReason?: string;
}

/** The persistent listing's rows. A row without `owner_state` comes from a
 *  server that ignored `persistent`: left out. */
export function keptSurfaces(rows: readonly ExposureState[]): KeptSurface[] {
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
      ...((r.starter_state === "stale" || r.starter_state === "unknown") && { starterState: r.starter_state }),
      ...(r.starter_reason && { starterReason: r.starter_reason }),
    });
  }
  return out;
}

/** A start the owner can mend by saving `on_event: start` again, which
 *  records their current credential for starts (RFC IH P4b). The other
 *  reasons need more than that (an active account, an agent that may adopt). */
export function renewableStarter(k: KeptSurface): boolean {
  return k.starterState === "stale" && (k.starterReason === "no_starter" || k.starterReason === "owner_token_gone");
}

/** A member id as typed, trimmed; null when it cannot name a user or a group
 *  (empty, a reserved `_` id such as `_person:`, a wildcard or whitespace
 *  inside). The server checks again and answers each entry. */
export function memberId(raw: string): string | null {
  const id = raw.trim();
  if (!id || id.startsWith("_") || id.includes("*") || /\s/.test(id)) return null;
  return id;
}
