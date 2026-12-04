import { useEffect, useState } from "react";
import { LoomcycleError, type LoomcycleClient } from "@loomcycle/client";
import { readStatus, statusChannels, type StatusChannel, type StatusValue } from "../lib/workspaceStatus";

/** A status channel with its latest value. */
export interface WorkspaceStatus extends StatusChannel, StatusValue {}

/** How often the listing is read while the chat is on screen. A status
 *  channel has no event (its publishes wake no one), so this is a poll. */
export const STATUS_POLL_MS = 5000;

/** The latest value of each status channel of the run's workspaces (RFC HL),
 *  read while `enabled` and the page is visible. A runtime that refuses the
 *  listing (older than 1.178, or a token without it) ends the polling for
 *  this run: the strip simply does not show. */
export function useWorkspaceStatus(
  client: LoomcycleClient,
  runId: string | null,
  enabled: boolean,
): WorkspaceStatus[] {
  const [statuses, setStatuses] = useState<WorkspaceStatus[]>([]);

  useEffect(() => {
    setStatuses([]);
    if (!enabled || !runId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ac = new AbortController();
    // Values by channel, kept across polls so an unchanged channel is not read again.
    const known = new Map<string, WorkspaceStatus>();

    const tick = async () => {
      if (stopped) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        schedule();
        return;
      }
      let list;
      try {
        list = await client.listChannels({ signal: ac.signal });
      } catch (e) {
        if (stopped || ac.signal.aborted) return;
        if (e instanceof LoomcycleError && (e.status === 403 || e.status === 404)) {
          stopped = true;
          return;
        }
        console.warn("[chat] workspace status poll failed", e);
        schedule();
        return;
      }
      try {
        const next: WorkspaceStatus[] = [];
        for (const ch of statusChannels(list.channels ?? [], runId)) {
          const key = `${ch.workspaceId}/${ch.channel}`;
          const prev = known.get(key);
          if (prev && prev.newestAt === ch.newestAt) {
            next.push(prev);
            continue;
          }
          if (!ch.newestAt) continue; // declared, nothing published yet
          let page;
          try {
            page = await client.peekWorkspaceChannel(ch.workspaceId, ch.channel, {
              maxMessages: 1,
              signal: ac.signal,
            });
          } catch (e) {
            // Released between the listing and the peek: gone with it.
            if (e instanceof LoomcycleError && e.status === 404) continue;
            throw e;
          }
          const last = page.messages[page.messages.length - 1];
          if (!last) continue;
          const status = { ...ch, ...readStatus(last.value) };
          known.set(key, status);
          next.push(status);
        }
        if (!stopped) setStatuses(next);
      } catch (e) {
        if (stopped || ac.signal.aborted) return;
        console.warn("[chat] workspace status poll failed", e);
      }
      schedule();
    };
    const schedule = () => {
      if (!stopped) timer = setTimeout(() => void tick(), STATUS_POLL_MS);
    };
    void tick();
    return () => {
      stopped = true;
      ac.abort();
      if (timer) clearTimeout(timer);
    };
  }, [client, runId, enabled]);

  return statuses;
}
