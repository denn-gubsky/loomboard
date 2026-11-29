import { useEffect, useState, type ReactNode } from "react";
import { Maximize2, Minimize2, RotateCw } from "lucide-react";
import { describeSurfaceClosed } from "../lib/surface";
import { useSurfaceFrame, type SurfaceHost } from "../hooks/useSurfaceFrame";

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
}) {
  const { view, reload } = useSurfaceFrame(host, exposureId, onClosed);
  const [full, setFull] = useState(false);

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
          {agent ? `Made by ${agent}` : "Made by the agent"} — interactive content, not loomboard
        </span>
        {actions}
        {ready && (
          <button
            type="button"
            className="surface-strip__btn"
            aria-label={full ? "Exit full size" : "Full size"}
            title={full ? "Exit full size (Esc)" : "Full size"}
            onClick={() => setFull((f) => !f)}
          >
            {full ? <Minimize2 size={14} aria-hidden /> : <Maximize2 size={14} aria-hidden />}
          </button>
        )}
      </div>
      <div className="surface-frame__body">
        {ready && (
          <iframe
            className="surface-frame__iframe"
            src={view.src}
            title={title || "Interactive page"}
            sandbox={FRAME_SANDBOX}
            referrerPolicy="no-referrer"
          />
        )}
        {ready && view.expired && (
          <div className="surface-frame__over" role="status">
            <span>This page's address expired. Reload it to use it again (it starts afresh).</span>
            <button type="button" onClick={reload}>
              <RotateCw size={14} aria-hidden /> Reload
            </button>
          </div>
        )}
        {view.status === "loading" && <div className="surface-frame__msg">Opening the page…</div>}
        {view.status === "gone" && (
          <div className="surface-frame__msg" role="status">
            {describeSurfaceClosed(view.closedReason)}
          </div>
        )}
        {view.status === "unavailable" && (
          <div className="surface-frame__msg" role="status">
            This loomcycle cannot show pages yet: its operator has to give it a secret key
            (LOOMCYCLE_SECRET_KEY).
          </div>
        )}
        {view.status === "error" && (
          <div className="surface-frame__msg" role="status">
            <span>The page could not be opened.</span>
            <button type="button" onClick={reload}>
              <RotateCw size={14} aria-hidden /> Try again
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
