import { describe, expect, it } from "vitest";
import type { ChannelDescriptor } from "@loomcycle/client";
import { readStatus, statusChannels, usesWorkspace } from "./workspaceStatus";
import type { ChatMessage } from "./eventReducer";

const ws = (channel: string, extra: Partial<ChannelDescriptor> = {}, from = "app", run = "r1"): ChannelDescriptor => ({
  name: `_ws/w1/${channel}`,
  message_count: 1,
  max_messages: 1,
  source: "workspace",
  newest_visible_at: "2026-12-04T10:00:00Z",
  workspace: { id: "w1", name: "job", state: "open", owner_run_id: run, channel, from },
  ...extra,
});

describe("statusChannels", () => {
  it("keeps the run's from-app channels that hold one message", () => {
    expect(statusChannels([ws("progress")], "r1")).toEqual([
      { workspaceId: "w1", workspace: "job", channel: "progress", newestAt: "2026-12-04T10:00:00Z" },
    ]);
  });

  it("leaves out other runs' workspaces, agent channels, event channels and ordinary channels", () => {
    const list = [
      ws("progress", {}, "app", "r2"),
      ws("control", {}, "agent"),
      ws("done", { max_messages: 256 }),
      ws("_runtime", { max_messages: undefined }, "runtime"),
      { name: "news", message_count: 3, max_messages: 1, source: "runtime" } as ChannelDescriptor,
    ];
    expect(statusChannels(list, "r1")).toEqual([]);
  });
});

describe("readStatus", () => {
  it("reads a percentage from pct, percent or progress", () => {
    expect(readStatus({ pct: 40, elapsed_s: 20 })).toEqual({ text: '{"pct":40,"elapsed_s":20}', pct: 40 });
    expect(readStatus({ progress: 75 }).pct).toBe(75);
  });

  it("gives no percentage for a value out of range or not a number", () => {
    expect(readStatus({ pct: 140 }).pct).toBeUndefined();
    expect(readStatus({ pct: "40" }).pct).toBeUndefined();
  });

  it("shows a string as it is and cuts a long value", () => {
    expect(readStatus("compiling")).toEqual({ text: "compiling" });
    expect(readStatus("x".repeat(300)).text).toHaveLength(160);
  });
});

describe("usesWorkspace", () => {
  const reply = (...parts: Extract<ChatMessage, { role: "assistant" }>["parts"]): ChatMessage => ({ role: "assistant", status: "done", parts });

  it("is true once a Workspace tool call or a page is in the conversation", () => {
    expect(usesWorkspace([reply({ type: "tool", call: { id: "t", name: "Workspace", input: {} } })])).toBe(true);
    expect(usesWorkspace([reply({ type: "surface", surface: { exposureId: "e", kind: "page", state: "live" } })])).toBe(true);
    expect(usesWorkspace([{ role: "channel", deliveries: [{ messageId: "m", channel: "@job/done", preview: "{}", wake: true }] }])).toBe(true);
  });

  it("is false for a conversation that never used one", () => {
    expect(usesWorkspace([{ role: "user", text: "hi" }, reply({ type: "text", text: "hello" })])).toBe(false);
  });
});
