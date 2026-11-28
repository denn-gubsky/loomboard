import { AppWindow, Pin, PinOff } from "lucide-react";
import type { SurfaceItem } from "../lib/eventReducer";
import { describeSurfaceState } from "../lib/surface";
import { useSurfacePins } from "../hooks/useSurfacePins";

/** A workspace page the agent published (RFC GW §5.3). The page itself is
 *  model-written content, so the card names who made it. */
export default function SurfaceCard({ surface, agent }: { surface: SurfaceItem; agent?: string }) {
  const pins = useSurfacePins();
  const live = surface.state === "live";
  const pinned = !!pins?.pinned.has(surface.exposureId);
  // A closed page is not worth pinning, but one pinned already can be unpinned.
  const canToggle = !!pins && (live || pinned);
  return (
    <div className={live ? "surface-card live" : "surface-card closed"} data-exposure={surface.exposureId}>
      <div className="surface-head">
        <AppWindow size={15} aria-hidden />
        <span className="surface-title">{surface.title || "Untitled page"}</span>
        <span className="surface-state">{live ? "Live" : "Closed"}</span>
        {canToggle && (
          <button
            type="button"
            className="surface-pin"
            aria-pressed={pinned}
            title={pinned ? "Unpin from the app panel" : "Pin to the app panel"}
            onClick={() => pins.toggle(surface, !pinned)}
          >
            {pinned ? <PinOff size={14} aria-hidden /> : <Pin size={14} aria-hidden />}
            {pinned ? "Unpin" : "Pin"}
          </button>
        )}
      </div>
      <div className="surface-by">{agent ? `Interactive page by ${agent}` : "Interactive page by the agent"}</div>
      <div className="surface-note">{describeSurfaceState(surface)}</div>
    </div>
  );
}
