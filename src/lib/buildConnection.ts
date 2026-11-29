import type { TokenProvider } from "@loomcycle/client";
import type { Connection } from "../chat/lib/createClient";
import { apiPrefix, bearerFetch } from "./bearerFetch";
import type { ConnectionSettings as ConnSettings } from "../state/settings";
import { isExtension, isTauri, proxyMode } from "./proxyMode";
import { getNativeFetch } from "./nativeTransport";
import { readRuntimeBaseUrl } from "./runtimeConfig";

/** How the app reaches a loomcycle: the address to call and the fetch to call
 *  it with. `fetch` undefined = the browser's own. */
export interface Transport {
  baseUrl: string;
  fetch?: typeof fetch;
}

/** The local loomcycle the desktop app and the dev/CLI proxy reach when the
 *  Base URL is blank. */
export const LOCAL_BASE_URL = "http://127.0.0.1:8787";

/** Which build is running, as blankBaseUrlMeans needs it. */
export interface Platform {
  tauri: boolean;
  extension: boolean;
  proxy: boolean;
}

const CURRENT: Platform = { tauri: isTauri, extension: isExtension, proxy: proxyMode };

/** The loomcycle Base URL a hosting server offers in /runtime-config.js, on a
 *  web build only. The desktop app and the extension ship the file too, empty,
 *  and are not hosted by anyone, so they never read it. */
export function hostedBaseUrl(
  platform: Platform = CURRENT,
  config: unknown = typeof window === "undefined" ? undefined : window.__LOOMBOARD_CONFIG__,
): string | null {
  if (platform.tauri || platform.extension) return null;
  return readRuntimeBaseUrl(config);
}

/** The loomcycle a blank Base URL reaches, the same answer transportFor
 *  gives. A sign-in's issuer must be on this address, so it must not guess.
 *  - The desktop app calls LOCAL_BASE_URL.
 *  - A hosted web build calls the Base URL its server offers (hostedBaseUrl):
 *    the Docker image proxies a blank one to its fixed upstream, whose issuer
 *    that is.
 *  - The dev/CLI proxy calls its own default target, which is LOCAL_BASE_URL
 *    unless LOOMBOARD_PROXY_TARGET says otherwise. The browser can't see that
 *    variable; if it was changed, the issuer check fails and its message asks
 *    for the address.
 *  - A plain production build calls same-origin, so blank is the page's own
 *    origin (loomboard hosted together with loomcycle).
 *  - The extension has no origin of loomcycle's, so blank means nothing: null. */
export function blankBaseUrlMeans(
  pageOrigin: string | undefined,
  platform: Platform = CURRENT,
  hosted: string | null = hostedBaseUrl(platform),
): string | null {
  if (platform.tauri) return LOCAL_BASE_URL;
  if (platform.extension) return null;
  if (hosted) return hosted;
  if (platform.proxy) return LOCAL_BASE_URL;
  return pageOrigin ?? null;
}

// The transport for a base URL. The transport detail (native HTTP on desktop,
// the dev proxy in the browser, or a direct URL) is the APP's concern — every
// client the app builds goes through here, so they all reach loomcycle the
// same way.
export function transportFor(baseUrl: string): Transport {
  if (isTauri) {
    // Desktop: hit the absolute loomcycle URL directly via native HTTP (Rust),
    // which bypasses webview CORS. getNativeFetch() is a stable singleton so
    // <Chat>'s client memo (keyed on connection.fetch) doesn't churn. Blank URL
    // → the same local default the CLI uses.
    return { baseUrl: baseUrl || LOCAL_BASE_URL, fetch: getNativeFetch() };
  }
  if (proxyMode) {
    // Same-origin /v1 through the dev/CLI proxy, which routes on this header.
    const target = baseUrl;
    return {
      baseUrl: "",
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        if (target) headers.set("x-loomcycle-target", target);
        return fetch(input, { ...init, headers });
      },
    };
  }
  // A blank Base URL on a hosted build means the one its server offers, as
  // blankBaseUrlMeans says; elsewhere it stays same-origin.
  return { baseUrl: baseUrl || hostedBaseUrl() || "" };
}

// Build the <Chat>-facing Connection from the persisted settings. Shared so
// every surface that embeds <Chat> (the chat pane, the agent portfolio, the
// workflow chat dock) builds it identically.
//
/** A sign-in session as the connection builders need it. */
export type SignInFor = TokenProvider & { readonly baseUrl: string };

/** The sign-in that may sign requests for these settings: a sign-in
 *  connection's own session, for the server it was issued by — never a
 *  session left over beside a pasted token or another Base URL. */
export function signInFor<T extends SignInFor>(s: ConnSettings, signIn: T | null | undefined): T | null {
  return s.auth === "oauth" && signIn && signIn.baseUrl === s.baseUrl ? signIn : null;
}

// Signed in with loomcycle, there is no static token to hand over: the
// Connection's fetch asks the sign-in for the current access token on every
// request to this loomcycle's API (see bearerFetch), so the embedded surfaces
// stay signed in across refreshes without knowing about sign-in at all.
export function buildConnection(s: ConnSettings, signIn?: SignInFor | null): Connection {
  const t = transportFor(s.baseUrl);
  const frame = frameBaseFor(s.baseUrl);
  const frames = frame === undefined ? {} : { frameBaseUrl: frame };
  const session = signInFor(s, signIn);
  if (!session) return s.auth === "oauth" ? { ...t, ...frames } : { ...t, ...frames, token: s.token };
  const pageHref = typeof location === "undefined" ? undefined : location.href;
  const prefix = apiPrefix(t.baseUrl, pageHref);
  const inner: typeof fetch = t.fetch ?? ((input, init) => fetch(input, init));
  return { baseUrl: t.baseUrl, ...frames, fetch: prefix ? bearerFetch(inner, session, prefix, pageHref) : inner };
}

/** Where workspace page frames load from, when not the transport's address.
 *  The dev/CLI proxy routes by a header a frame cannot send, so behind it a
 *  frame loads from the runtime's own address (its path carries its own
 *  capability; no header needed). A blank Base URL stays same-origin, which
 *  the proxy sends to its default runtime, the one the API calls reach too.
 *  Elsewhere frames load from the transport's address: undefined. */
export function frameBaseFor(baseUrl: string, platform: Platform = CURRENT): string | undefined {
  return platform.proxy && !platform.tauri && !platform.extension ? baseUrl.replace(/\/+$/, "") : undefined;
}
