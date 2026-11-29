// Where a workspace page's frame loads from (loomcycle RFC HI). The frame
// path carries its own capability, so it needs no header and no proxy: it
// loads from the runtime's own address, or from this page's origin when the
// host reaches loomcycle same-origin.

/** The frame's `src`: `base` (the runtime's address, "" for same-origin)
 *  joined with the minted `framePath`. Null for a path that is not a plain
 *  absolute path on that address, so a malformed answer never becomes a
 *  `javascript:` or another site's URL. */
export function frameUrl(base: string, framePath: string): string | null {
  if (!framePath.startsWith("/") || framePath.startsWith("//") || /[\s\\]/.test(framePath)) return null;
  return base.replace(/\/+$/, "") + framePath;
}

/** Until when a minted frame keeps working (ms since the epoch): its own
 *  `expires_at`, or the end of a lease held on the page when that is later.
 *  Undefined when neither is known. */
export function frameValidUntil(mintedUntil: number | undefined, leaseUntil: number | undefined): number | undefined {
  if (mintedUntil === undefined) return leaseUntil;
  if (leaseUntil === undefined) return mintedUntil;
  return Math.max(mintedUntil, leaseUntil);
}

/** The frame calls of a client, or null when it predates them (client before
 *  1.174.0). */
export interface FrameApi {
  exposureFrame(id: string): Promise<{ frame_path: string; expires_at: string }>;
  getExposure?(id: string): Promise<{ state: string; closed_reason?: string }>;
}

export function frameApiOf(client: unknown): FrameApi | null {
  const c = client as Partial<FrameApi> | null;
  return c && typeof c.exposureFrame === "function" ? (c as FrameApi) : null;
}
