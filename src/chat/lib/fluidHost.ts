// The host channel between loomboard and a FluidUI surface's page (RFC HM §7).
// A FluidUI surface is a workspace page whose shell renders an agent's UI
// tree; loomboard tells it how to look (theme, language, size, motion, the
// design tokens) and whether it is on screen, and it tells loomboard the
// height it wants, its title, and that it changed while not seen.
//
// The page is model-written active content in a sandboxed frame. What it
// sends is data, checked shape by shape here, never a command; what loomboard
// sends is display context only, never a credential. Every message is
// `{fluidHost: 1, type, ...}`.

export const FLUID_HOST_VERSION = 1;

/** What loomboard tells the page about where it is shown. */
export interface HostContext {
  color_scheme: "light" | "dark";
  /** BCP 47, as the chat's own language. */
  locale: string;
  /** The frame's size in CSS pixels. */
  width: number;
  height: number;
  reduced_motion: boolean;
  /** The chat's design tokens (colours, fonts), so the surface looks at home. */
  tokens?: Record<string, string>;
}

export type HostMessage =
  | ({ fluidHost: 1; type: "context" } & HostContext)
  | { fluidHost: 1; type: "visibility"; visible: boolean };

export function contextMessage(ctx: HostContext): HostMessage {
  return { fluidHost: FLUID_HOST_VERSION, type: "context", ...ctx };
}

export function visibilityMessage(visible: boolean): HostMessage {
  return { fluidHost: FLUID_HOST_VERSION, type: "visibility", visible };
}

/** What the page may ask of loomboard. */
export type PageMessage =
  | { type: "size"; height: number }
  | { type: "title"; title: string }
  | { type: "attention" };

/** The tallest inline height a page may ask for, in CSS pixels. */
export const MAX_PAGE_HEIGHT = 4000;
const MAX_TITLE = 120;

/** A page's message when it is one of the three requests, else null.
 *  Anything else, a wrong version or a malformed value included, is dropped. */
export function parsePageMessage(data: unknown): PageMessage | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const m = data as Record<string, unknown>;
  if (m.fluidHost !== FLUID_HOST_VERSION) return null;
  switch (m.type) {
    case "size": {
      const h = m.height;
      if (typeof h !== "number" || !Number.isFinite(h) || h <= 0) return null;
      return { type: "size", height: Math.min(Math.round(h), MAX_PAGE_HEIGHT) };
    }
    case "title": {
      if (typeof m.title !== "string") return null;
      // One plain line: no control characters, no line breaks.
      const title = m.title.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, MAX_TITLE);
      return title ? { type: "title", title } : null;
    }
    case "attention":
      return { type: "attention" };
    default:
      return null;
  }
}

/** The chat's CSS variables a surface may borrow, by token name. */
export const TOKEN_VARS: Record<string, string> = {
  bg: "--bg",
  surface: "--bg-elevated",
  text: "--text",
  text_dim: "--text-dim",
  accent: "--accent",
  border: "--border",
  danger: "--danger",
  ok: "--ok",
  warn: "--warn",
  font_sans: "--font-sans",
  font_mono: "--font-mono",
};

const MAX_TOKEN = 200;

/** The design tokens, read through `read` (a computed style's
 *  getPropertyValue). Empty values are left out; none at all gives undefined. */
export function readTokens(read: (cssVar: string) => string): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const [name, cssVar] of Object.entries(TOKEN_VARS)) {
    const v = read(cssVar).trim();
    if (v && v.length <= MAX_TOKEN) out[name] = v;
  }
  return Object.keys(out).length ? out : undefined;
}
