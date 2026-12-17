import type { SurfaceItem } from "./eventReducer";
import { en, type ChatMessages } from "../i18n/en";

/** Why a page closed, in words (`surface_closed.reason`, RFC GW D24, and a
 *  persistent surface's `closed_reason`, RFC IH §6.13.5). */
export function describeSurfaceClosed(reason: string | undefined, t: ChatMessages = en): string {
  switch (reason) {
    case "unexposed":
      return t.surface.closedByAgent;
    case "released":
      return t.surface.closedReleased;
    case "idle":
      return t.surface.closedIdle;
    case "lost":
      return t.surface.closedLost;
    // A persistent surface's reasons (RFC IH §6.13.5).
    case "closed":
      return t.surface.closedForGood;
    case "discarded":
    case "erased":
      return t.surface.closedDiscarded;
    case "owner_gone":
      return t.surface.closedOwnerGone;
    case "expired":
      return t.surface.closedExpired;
    case "persist_off":
      return t.surface.closedPersistOff;
    default:
      return t.surface.closed;
  }
}

/** The card's one-line status. Until loomcycle can open a page in a frame
 *  (G35, RFC HI), a live page can only be named, not shown. */
export function describeSurfaceState(
  s: Pick<SurfaceItem, "state" | "closedReason" | "kind">,
  t: ChatMessages = en,
): string {
  if (s.state === "closed") return describeSurfaceClosed(s.closedReason, t);
  return s.kind === "panel" ? t.surface.cannotShowBeside : t.surface.cannotShowHere;
}
