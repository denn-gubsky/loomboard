// A long job's status, as its workspace's status channels hold it (RFC HL).
// A program reports progress on a `from: "app"` channel declared with
// `max_messages: 1`: only the latest value is kept, the agent is not woken,
// and nothing reaches the chat stream for it. The person sees it here, read
// from the channel listing and a peek of each such channel.
//
// The value is the program's, so it is untrusted and shown as plain text.

import type { ChannelDescriptor } from "@loomcycle/client";
import type { ChatMessage } from "./eventReducer";

/** One status channel of the chat run's workspaces. */
export interface StatusChannel {
  workspaceId: string;
  /** The workspace's name, as the agent named it. */
  workspace: string;
  channel: string;
  /** When its value last changed (RFC 3339), so an unchanged one is not read again. */
  newestAt?: string;
}

/** The status channels of the workspaces `runId` opened, in listing order:
 *  each `from: "app"` channel that keeps one message. */
export function statusChannels(list: readonly ChannelDescriptor[], runId: string): StatusChannel[] {
  const out: StatusChannel[] = [];
  for (const d of list) {
    const ws = d.workspace;
    if (d.source !== "workspace" || !ws || ws.owner_run_id !== runId) continue;
    if (ws.from !== "app" || d.max_messages !== 1) continue;
    out.push({ workspaceId: ws.id, workspace: ws.name, channel: ws.channel, newestAt: d.newest_visible_at || undefined });
  }
  return out;
}

/** A status value as a line of text and, when it says one, a percentage. */
export interface StatusValue {
  text: string;
  /** 0–100, from a `pct`, `percent` or `progress` number in the value. */
  pct?: number;
}

const MAX_TEXT = 160;

export function readStatus(value: unknown): StatusValue {
  let pct: number | undefined;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const o = value as Record<string, unknown>;
    for (const key of ["pct", "percent", "progress"]) {
      const v = o[key];
      if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100) {
        pct = v;
        break;
      }
    }
  }
  const raw = typeof value === "string" ? value : JSON.stringify(value) ?? "";
  const text = raw.length > MAX_TEXT ? raw.slice(0, MAX_TEXT - 1) + "…" : raw;
  return pct === undefined ? { text } : { text, pct };
}

/** Whether the conversation has used a workspace: a Workspace tool call, a
 *  page, or a message from a channel. Until then there is nothing to look for, and
 *  the chat makes no listing call. */
export function usesWorkspace(messages: readonly ChatMessage[]): boolean {
  for (const m of messages) {
    if (m.role === "channel") return true;
    if (m.role !== "assistant") continue;
    for (const p of m.parts) {
      if (p.type === "surface") return true;
      if (p.type === "tool" && p.call.name === "Workspace") return true;
    }
  }
  return false;
}
