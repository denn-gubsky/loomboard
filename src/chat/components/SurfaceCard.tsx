import { AppWindow } from "lucide-react";
import type { SurfaceItem } from "../lib/eventReducer";
import { describeSurfaceState } from "../lib/surface";

/** A workspace page the agent published (RFC GW §5.3). The page itself is
 *  model-written content, so the card names who made it. */
export default function SurfaceCard({ surface, agent }: { surface: SurfaceItem; agent?: string }) {
  const live = surface.state === "live";
  return (
    <div className={live ? "surface-card live" : "surface-card closed"} data-exposure={surface.exposureId}>
      <div className="surface-head">
        <AppWindow size={15} aria-hidden />
        <span className="surface-title">{surface.title || "Untitled page"}</span>
        <span className="surface-state">{live ? "Live" : "Closed"}</span>
      </div>
      <div className="surface-by">{agent ? `Interactive page by ${agent}` : "Interactive page by the agent"}</div>
      <div className="surface-note">{describeSurfaceState(surface)}</div>
    </div>
  );
}
