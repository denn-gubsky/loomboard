import type { SurfaceItem } from "./eventReducer";
import { en, type ChatMessages } from "../i18n/en";

/** Why a page closed, in words (`surface_closed.reason`, RFC GW D24). */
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
