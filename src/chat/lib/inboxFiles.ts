// Files a run's tools produced: the run's inbox (loomcycle's File tool). A
// tool that returns a file (File op=render, a download, an MCP blob) keeps it
// under `volume:inbox:<dir>/<name>` and the stream says so with
// `file_captured`; an agent may also link it as `[name](volume:inbox:<path>)`.
// The bytes come from `GET /v1/runs/{run_id}/inbox/{path}` with the caller's
// own bearer, and only while the run lives: the inbox is deleted when the run
// ends, and a parked interactive chat is still a live run.

/** A file the run kept in its inbox, as the chat shows it. */
export interface InboxFile {
  /** Relative to the inbox root, e.g. `rendered/report.pdf`. */
  path: string;
  /** The run whose tool kept it; the download needs it. */
  runId?: string;
  mediaType?: string;
  size?: number;
  /** `render`, `http`, `mcp:<server>/<tool>`, … */
  origin?: string;
}

// The runtime names inbox files from `[A-Za-z0-9._-]` (TOOLS.md, "Names") under
// folders it makes (`documents/`, `web/<host>/`, `rendered/`). Strict on
// purpose: this decides which hrefs get past the Markdown URL sanitizer.
const SEGMENT = "[A-Za-z0-9_-][A-Za-z0-9._-]{0,254}";
const INBOX_REF = new RegExp(`^volume:inbox:(${SEGMENT}(?:/${SEGMENT})*)$`);

/** The inbox path a `volume:inbox:` reference names, or null for anything
 *  else (another volume, a `..` segment, an empty or odd name). */
export function parseInboxRef(ref: string): string | null {
  const m = INBOX_REF.exec(ref);
  if (!m) return null;
  return m[1].split("/").some((s) => s === "." || s === "..") ? null : m[1];
}

/** The file a `file_captured` event reports, or null when it is not one the
 *  inbox holds. */
export function inboxFileFrom(info: {
  ref?: string;
  media_type?: string;
  size?: number;
  origin?: string;
  run_id?: string;
} | undefined): InboxFile | null {
  const path = info?.ref ? parseInboxRef(info.ref) : null;
  if (!path) return null;
  return {
    path,
    ...(info?.run_id && { runId: info.run_id }),
    ...(info?.media_type && { mediaType: info.media_type }),
    ...(typeof info?.size === "number" && { size: info.size }),
    ...(info?.origin && { origin: info.origin }),
  };
}

/** The run that kept `path`, by the newest file the chat saw at that path
 *  (a later run's file of the same name is the one a later link means), else
 *  `fallback` (the chat's current run). */
export function runForInboxPath(
  files: readonly InboxFile[],
  path: string,
  fallback: string | undefined,
): string | undefined {
  for (let i = files.length - 1; i >= 0; i--) {
    if (files[i].path === path && files[i].runId) return files[i].runId;
  }
  return fallback;
}

const MAX_NAME = 120;

/** A name to save the file under: the last segment of what the server or the
 *  path names, with no separators or control characters. `fallback` when
 *  nothing usable is left. */
export function saveName(name: string | undefined, fallback: string): string {
  const last = (name ?? "").split(/[\\/]/).pop() ?? "";
  const clean = last
    .replace(/[\u0000-\u001f\u007f]+/g, "")
    .replace(/^[.\s]+/, "")
    .trim()
    .slice(0, MAX_NAME);
  return clean || fallback;
}

/** "38 KB", "1.2 MB": a file's size for a person. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let v = bytes / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[u]}`;
}

/** The inbox download call of a client, or null when it predates it. */
export interface InboxApi {
  downloadRunInboxFile(
    runId: string,
    path: string,
  ): Promise<{ bytes: Uint8Array; contentType: string; filename: string }>;
}

export function inboxApiOf(client: unknown): InboxApi | null {
  const c = client as Partial<InboxApi> | null;
  return c && typeof c.downloadRunInboxFile === "function" ? (c as InboxApi) : null;
}

export type InboxFetchResult =
  | { ok: true; blob: Blob; name: string }
  /** The file, or its whole inbox, is gone (the run ended). */
  | { ok: false; reason: "gone" }
  | { ok: false; reason: "failed" };

/** Fetch an inbox file as a Blob to save. Never opened in the page: the type
 *  is kept only for the saved file. */
export async function fetchInboxFile(api: InboxApi, runId: string, path: string): Promise<InboxFetchResult> {
  try {
    const r = await api.downloadRunInboxFile(runId, path);
    const fallback = path.split("/").pop() || "file";
    return {
      ok: true,
      blob: new Blob([r.bytes as BlobPart], { type: r.contentType || "application/octet-stream" }),
      name: saveName(r.filename, fallback),
    };
  } catch (err) {
    const status = (err as { status?: unknown } | null)?.status;
    return status === 404 ? { ok: false, reason: "gone" } : { ok: false, reason: "failed" };
  }
}
