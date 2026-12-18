import { useEffect, useRef, useState, type ReactNode } from "react";
import { Maximize2, Minimize2, RotateCw } from "lucide-react";
import { describeSurfaceClosed } from "../lib/surface";
import { useSurfaceFrame, type SurfaceHost } from "../hooks/useSurfaceFrame";
import { useFluidHost } from "../hooks/useFluidHost";
import { useI18n } from "../i18n";

// The iframe's sandbox. Never allow-same-origin (the page would share
// loomboard's origin, and the bearer in its storage, when served through the
// same-origin proxy), allow-popups or allow-top-navigation. It matches the
// route's own CSP sandbox, and is set here too so a proxy that dropped that
// header cannot hand the page more. A test pins it.
export const FRAME_SANDBOX = "allow-scripts allow-forms";

/** A live workspace page in a sandboxed frame (workspace apps plan, D1 and
 *  D3). It holds the page's lease while mounted. The strip outside the frame
 *  says whose content it is, so a page that imitates a sign-in form does not
 *  pass for loomboard. */
export default function SurfaceFrame({
  host,
  exposureId,
  title,
  agent,
  actions,
  fill,
  onClosed,
  fluid,
  onTitle,
  onAttention,
  paused,
  sharedBy,
}: {
  host: SurfaceHost;
  exposureId: string;
  title?: string;
  agent?: string;
  /** Controls for the strip, before the full-size toggle (e.g. Pin). */
  actions?: ReactNode;
  /** Fill the parent's height (the app panel) instead of a bounded height. */
  fill?: boolean;
  /** Told once that the page turned out closed. */
  onClosed?: (reason: string | undefined) => void;
  /** A FluidUI surface (RFC HM §7): speak the host channel with its page.
   *  The page's wanted height then sizes the inline frame. */
  fluid?: boolean;
  /** The page's title, as it asks (FluidUI only). Untrusted text. */
  onTitle?: (title: string) => void;
  /** The page changed while not on screen (FluidUI only). */
  onAttention?: () => void;
  /** Its workspace is lost and the page kept: kept mounted, dimmed, with a
   *  line saying why, until the workspace is ready again. */
  paused?: boolean;
  /** A page another person shared with this user (loomcycle RFC IH): who,
   *  and whether this user may act in it. The strip says so, outside the
   *  page's reach. It labels, never permits: the page and the server decide. */
  sharedBy?: { owner: string; role: "participant" | "viewer" };
}) {
  const { t, locale } = useI18n();
  const { view, reload } = useSurfaceFrame(host, exposureId, onClosed);
  const [full, setFull] = useState(false);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [askedHeight, setAskedHeight] = useState<number>();
  useFluidHost(frameRef, !!fluid && view.status === "ready", locale, {
    onSize: setAskedHeight,
    onTitle,
    onAttention,
  });
  // Inline only: in the panel or at full size the frame fills its space. The
  // floor keeps a page that asks for nothing usable; the ceiling keeps one
  // from pushing the chat off screen.
  const bodyStyle =
    askedHeight !== undefined && !fill && !full
      ? { height: `clamp(120px, ${askedHeight}px, 80vh)` }
      : undefined;

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFull(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  const ready = view.status === "ready";
  return (
    <div className={`surface-frame${fill ? " fill" : ""}${full ? " full" : ""}`}>
      <div className="surface-strip">
        <span className="surface-strip__who">
          {sharedBy ? t.surface.sharedBy(sharedBy.owner, sharedBy.role === "viewer", agent) : t.surface.madeBy(agent)}
        </span>
        {actions}
        {ready && (
          <button
            type="button"
            className="surface-strip__btn"
            aria-label={full ? t.surface.exitFullSize : t.surface.fullSize}
            title={full ? `${t.surface.exitFullSize} (Esc)` : t.surface.fullSize}
            onClick={() => setFull((f) => !f)}
          >
            {full ? <Minimize2 size={14} aria-hidden /> : <Maximize2 size={14} aria-hidden />}
          </button>
        )}
      </div>
      <div
        className={`surface-frame__body${bodyStyle ? " sized" : ""}${paused ? " paused" : ""}`}
        style={bodyStyle}
      >
        {ready && (
          <iframe
            ref={frameRef}
            className="surface-frame__iframe"
            src={view.src}
            title={title || t.surface.interactivePage}
            sandbox={FRAME_SANDBOX}
            referrerPolicy="no-referrer"
          />
        )}
        {ready && paused && !view.expired && (
          <div className="surface-frame__over" role="status">
            <span>{t.surface.paused}</span>
          </div>
        )}
        {ready && view.expired && (
          <div className="surface-frame__over" role="status">
            <span>{t.surface.expired}</span>
            <button type="button" onClick={reload}>
              <RotateCw size={14} aria-hidden /> {t.surface.reload}
            </button>
          </div>
        )}
        {view.status === "loading" && <div className="surface-frame__msg">{t.surface.opening}</div>}
        {view.status === "gone" && (
          <div className="surface-frame__msg" role="status">
            {describeSurfaceClosed(view.closedReason, t)}
          </div>
        )}
        {view.status === "unavailable" && (
          <div className="surface-frame__msg" role="status">
            {t.surface.noSecretKey}
          </div>
        )}
        {view.status === "error" && (
          <div className="surface-frame__msg" role="status">
            <span>{t.surface.openFailed}</span>
            <button type="button" onClick={reload}>
              <RotateCw size={14} aria-hidden /> {t.surface.tryAgain}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
