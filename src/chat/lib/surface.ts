import type { SurfaceItem } from "./eventReducer";

/** Why a page closed, in words (`surface_closed.reason`, RFC GW D24). */
export function describeSurfaceClosed(reason: string | undefined): string {
  switch (reason) {
    case "unexposed":
      return "The agent closed it.";
    case "released":
      return "Its workspace was released, so the page stopped with it.";
    case "idle":
      return "It closed after a while without use.";
    case "lost":
      return "The worker running its workspace went away.";
    default:
      return "It closed.";
  }
}

/** The card's one-line status. Until loomcycle can open a page in a frame
 *  (G35, RFC HI), a live page can only be named, not shown. */
export function describeSurfaceState(s: Pick<SurfaceItem, "state" | "closedReason" | "kind">): string {
  if (s.state === "closed") return describeSurfaceClosed(s.closedReason);
  const where = s.kind === "panel" ? "beside the chat" : "here";
  return `It is running, but loomboard cannot show it ${where} yet: that needs a newer loomcycle.`;
}
