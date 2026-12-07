import { createContext, useCallback, useContext, useRef, useState } from "react";
import { fetchInboxFile, inboxApiOf, runForInboxPath, type InboxFile } from "../lib/inboxFiles";
import { downloadBlob } from "../lib/imageExport";

/** What a download needs from its chat: the client (called with the caller's
 *  own bearer), the files the transcript shows, and the chat's current run
 *  for a link no capture names. */
export interface InboxHost {
  client: unknown;
  files: readonly InboxFile[];
  runId?: string;
}

// Provided by <Chat>; null outside one, where a file is named, not downloaded.
export const InboxHostContext = createContext<InboxHost | null>(null);

export type InboxDownloadState = "idle" | "busy" | "gone" | "failed";

/** Download the inbox file at `path` (of `runId`, else the run the chat saw
 *  keep it). `available` is false when there is no host, no client call, or
 *  no run to ask. */
export function useInboxDownload(path: string, runId?: string) {
  const host = useContext(InboxHostContext);
  const api = host ? inboxApiOf(host.client) : null;
  const run = runId ?? (host ? runForInboxPath(host.files, path, host.runId) : undefined);
  const [state, setState] = useState<InboxDownloadState>("idle");
  const busy = useRef(false);

  const download = useCallback(async () => {
    if (!api || !run || busy.current) return;
    busy.current = true;
    setState("busy");
    const r = await fetchInboxFile(api, run, path);
    busy.current = false;
    if (r.ok) {
      downloadBlob(r.blob, r.name);
      setState("idle");
    } else {
      setState(r.reason);
    }
  }, [api, run, path]);

  return { available: !!api && !!run, state, download };
}
