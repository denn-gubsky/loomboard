import { describe, expect, it } from "vitest";
import { channelSource, deliveryFrom, runtimeNotice, startsTurn } from "./channelDelivery";
import type { ChatEvent } from "./events";

function delivery(channel: Record<string, unknown>): ChatEvent {
  return { type: "channel_delivery", channel } as unknown as ChatEvent;
}

describe("channelSource", () => {
  it("names a workspace channel's app and the channel", () => {
    expect(channelSource("@sim/done")).toEqual({ kind: "app", workspace: "sim", name: "done" });
  });

  it("names the workspace's runtime channel as the runtime", () => {
    expect(channelSource("@sim/_runtime")).toEqual({ kind: "runtime", workspace: "sim" });
  });

  it("keeps an ordinary channel as a channel", () => {
    expect(channelSource("news")).toEqual({ kind: "channel", name: "news" });
  });
});

describe("runtimeNotice", () => {
  it("reads an exited notice whose output tail was cut from the preview", () => {
    const preview = '{"notice":"exited","server":"srv-2","exit_code":137,"output_tail":"Traceback (most recent call last):\\n  File \\"job.py\\"…';
    expect(runtimeNotice(preview)).toEqual({ notice: "exited", server: "srv-2", exitCode: 137 });
  });

  it("reads lost and throttled notices", () => {
    expect(runtimeNotice('{"notice":"lost"}')).toEqual({ notice: "lost" });
    expect(runtimeNotice('{"notice":"throttled","channel":"progress","dropped":12}')).toEqual({
      notice: "throttled",
      channel: "progress",
      dropped: 12,
    });
  });

  it("returns null for a message that names no known notice", () => {
    expect(runtimeNotice('{"notice":"rebooted"}')).toBeNull();
    expect(runtimeNotice("not json")).toBeNull();
  });
});

describe("deliveryFrom", () => {
  it("returns a listener's delivery with its preview and wake", () => {
    const ev = delivery({ channel: "@sim/done", message_id: "msg_1", payload_preview: '{"ok":true}', listener: true, wake: true });
    expect(deliveryFrom(ev)).toEqual({ messageId: "msg_1", channel: "@sim/done", preview: '{"ok":true}', wake: true });
  });

  it("returns null for a subscribe's delivery, which is not input to the run", () => {
    expect(deliveryFrom(delivery({ channel: "news", message_id: "msg_1", payload_preview: "x" }))).toBeNull();
  });
});

describe("startsTurn", () => {
  it("is true for a waking delivery and for model output", () => {
    expect(startsTurn(delivery({ channel: "@sim/done", message_id: "m", listener: true, wake: true }))).toBe(true);
    expect(startsTurn({ type: "text", text: "hi" } as ChatEvent)).toBe(true);
    expect(startsTurn({ type: "tool_call" } as ChatEvent)).toBe(true);
  });

  it("is false for a delivery that waits for the next turn, and for bookkeeping events", () => {
    expect(startsTurn(delivery({ channel: "@sim/progress", message_id: "m", listener: true, wake: false }))).toBe(false);
    expect(startsTurn({ type: "usage" } as ChatEvent)).toBe(false);
    expect(startsTurn({ type: "awaiting_input" } as ChatEvent)).toBe(false);
  });
});
