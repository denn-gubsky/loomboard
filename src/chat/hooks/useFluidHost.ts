import { useEffect, useRef, type RefObject } from "react";
import {
  contextMessage,
  parsePageMessage,
  readTokens,
  visibilityMessage,
  type HostContext,
  type HostMessage,
  type PageMessage,
} from "../lib/fluidHost";

export interface FluidHostHandlers {
  onSize?: (height: number) => void;
  onTitle?: (title: string) => void;
  onAttention?: () => void;
}

/** The FluidUI host channel on one frame (RFC HM §7), while `enabled`.
 *
 *  The frame's sandbox has no allow-same-origin, so its origin is opaque
 *  ("null") and a message to it can only be addressed to "*". That is safe
 *  because what is sent is display context only. A message from it is taken
 *  only when it comes from this frame's own window: the source check is the
 *  binding, since the origin names nothing. */
export function useFluidHost(
  frameRef: RefObject<HTMLIFrameElement | null>,
  enabled: boolean,
  locale: string,
  handlers: FluidHostHandlers,
): void {
  // Read when a message arrives, so new handlers need no new listeners.
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const frame = frameRef.current;
    if (!enabled || !frame) return;

    const post = (m: HostMessage) => frame.contentWindow?.postMessage(m, "*");
    const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const themed = frame.closest("[data-theme]") ?? document.documentElement;

    const context = (): HostContext => {
      const style = getComputedStyle(frame);
      const rect = frame.getBoundingClientRect();
      const theme = themed.getAttribute("data-theme");
      return {
        // The chat is dark unless told otherwise (its own default).
        color_scheme: theme === "light" ? "light" : "dark",
        locale,
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        reduced_motion: Boolean(motion?.matches),
        tokens: readTokens((v) => style.getPropertyValue(v)),
      };
    };
    // Nothing is sent until the page says it listens (`ready`): a message
    // before that is lost. Each `ready` is a new document (a reload, a
    // re-minted frame), which has heard nothing, so it gets everything.
    let ready = false;
    let last = "";
    let visible = true;
    const sendContext = () => {
      if (!ready) return;
      const m = contextMessage(context());
      const key = JSON.stringify(m);
      if (key === last) return;
      last = key;
      post(m);
    };
    const onReady = () => {
      ready = true;
      last = "";
      sendContext();
      post(visibilityMessage(visible));
    };

    const io =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver((entries) => {
            const now = entries.some((e) => e.isIntersecting);
            if (now === visible) return;
            visible = now;
            if (ready) post(visibilityMessage(visible));
          });
    io?.observe(frame);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(sendContext);
    ro?.observe(frame);
    const mo = new MutationObserver(sendContext);
    mo.observe(themed, { attributes: true, attributeFilter: ["data-theme"] });
    motion?.addEventListener?.("change", sendContext);

    const onMessage = (e: MessageEvent) => {
      if (e.source === null || e.source !== frame.contentWindow) return;
      const m: PageMessage | null = parsePageMessage(e.data);
      if (!m) return;
      if (m.type === "ready") return onReady();
      const h = handlersRef.current;
      if (m.type === "size") h.onSize?.(m.height);
      else if (m.type === "title") h.onTitle?.(m.title);
      else h.onAttention?.();
    };
    window.addEventListener("message", onMessage);

    return () => {
      io?.disconnect();
      ro?.disconnect();
      mo.disconnect();
      motion?.removeEventListener?.("change", sendContext);
      window.removeEventListener("message", onMessage);
    };
    // The locale is sent again when it changes; the frame element is read
    // from the ref when the effect runs (it mounts with the ready view).
  }, [frameRef, enabled, locale]);
}
