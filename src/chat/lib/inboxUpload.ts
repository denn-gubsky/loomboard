import type { StagedAttachment } from "./attachments";

// A document's extracted text loses its pictures and layout, so the original
// file also goes into the run's inbox (RFC HE F1, `PUT /v1/runs/{id}/inbox/{name}`),
// where the agent reads it with the File tool. Only a live run you own has an
// inbox to put into, so this runs just before a turn is handed to one.

/** The inbox upload call of a client, or null when it predates it. */
export interface InboxPutApi {
  putInboxFile(
    runId: string,
    name: string,
    data: Blob,
    opts?: { contentType?: string; signal?: AbortSignal },
  ): Promise<{ ref: string }>;
}

export function inboxPutApiOf(client: unknown): InboxPutApi | null {
  const c = client as Partial<InboxPutApi> | null;
  return c && typeof c.putInboxFile === "function" ? (c as InboxPutApi) : null;
}

/** Put each ready attachment's original file into the run's inbox. Returns the
 *  inbox reference per attachment id. A file that cannot be put (too large, an
 *  older runtime, the run just ended) is left out: its text still goes with
 *  the turn. */
export async function keepOriginals(
  api: InboxPutApi | null,
  runId: string,
  attachments: readonly StagedAttachment[],
  signal?: AbortSignal,
): Promise<Record<string, string>> {
  const refs: Record<string, string> = {};
  if (!api) return refs;
  for (const a of attachments) {
    if (a.status !== "ready" || !a.original) continue;
    try {
      const r = await api.putInboxFile(runId, a.name, a.original, {
        ...(a.original.type && { contentType: a.original.type }),
        ...(signal && { signal }),
      });
      if (r?.ref) refs[a.id] = r.ref;
    } catch (e) {
      if (signal?.aborted) throw e;
      console.warn("[chat] could not put the original file into the run's inbox", e);
    }
  }
  return refs;
}
