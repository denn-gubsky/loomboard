import { useState } from "react";
import { AppWindow, Pin, PinOff } from "lucide-react";
import type { SurfaceItem } from "../lib/eventReducer";
import { describeSurfaceState } from "../lib/surface";
import { useSurfacePins } from "../hooks/useSurfacePins";
import { canFrame, useSurfaceHost } from "../hooks/useSurfaceFrame";
import SurfaceFrame from "./SurfaceFrame";
import { useI18n } from "../i18n";

/** A workspace page the agent published (RFC GW §5.3). The page itself is
 *  model-written content, so the card names who made it. A live page shows
 *  in a frame, unless it is pinned: the app panel shows it then, and a second
 *  frame would run a second copy of the app. */
export default function SurfaceCard({ surface, agent }: { surface: SurfaceItem; agent?: string }) {
  const { t } = useI18n();
  const pins = useSurfacePins();
  const host = useSurfaceHost();
  const live = surface.state === "live";
  const pinned = !!pins?.pinned.has(surface.exposureId);
  // A closed page is not worth pinning, but one pinned already can be unpinned.
  const canToggle = !!pins && (live || pinned);
  const framed = live && !pinned && canFrame(host);
  // A FluidUI page may name itself (RFC HM §7). Shown as the card's label
  // only; the strip below still says the content is the agent's.
  const [pageTitle, setPageTitle] = useState<string>();
  return (
    <div className={live ? "surface-card live" : "surface-card closed"} data-exposure={surface.exposureId}>
      <div className="surface-head">
        <AppWindow size={15} aria-hidden />
        <span className="surface-title">{pageTitle || surface.title || t.surface.untitled}</span>
        <span className="surface-state" title={live && surface.parked ? t.surface.keptNote : undefined}>
          {!live ? t.surface.closedBadge : surface.parked ? t.surface.kept : t.surface.live}
        </span>
        {canToggle && (
          <button
            type="button"
            className="surface-pin"
            aria-pressed={pinned}
            title={pinned ? t.surface.unpinTitle : t.surface.pinTitle}
            onClick={() => pins.toggle(surface, !pinned)}
          >
            {pinned ? <PinOff size={14} aria-hidden /> : <Pin size={14} aria-hidden />}
            {pinned ? t.surface.unpin : t.surface.pin}
          </button>
        )}
      </div>
      {framed ? (
        <SurfaceFrame
          host={host}
          exposureId={surface.exposureId}
          title={surface.title}
          agent={agent}
          onClosed={(reason) => host.onClosed?.({ ...surface, state: "closed", closedReason: reason })}
          fluid={surface.fluid}
          onTitle={setPageTitle}
          paused={surface.paused}
        />
      ) : (
        <>
          <div className="surface-by">{t.surface.pageBy(agent)}</div>
          <div className="surface-note">
            {live && pinned ? t.surface.openInPanel : describeSurfaceState(surface, t)}
          </div>
        </>
      )}
    </div>
  );
}
