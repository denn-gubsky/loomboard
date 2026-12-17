import { describe, expect, it } from "vitest";
import { channelSource, deliveryAuthor, deliveryFrom, fluidEvent, runtimeNotice, startsTurn, storedPublisher, type ChannelDelivery } from "./channelDelivery";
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

describe("fluidEvent", () => {
  const d = (channel: string, preview: string) => ({ messageId: "m", channel, preview, wake: true });

  it("reads what the person did from a surface's events and input channels", () => {
    const ev = '{"fluid":1,"kind":"event","rev":7,"node":"answer-yes","name":"choose","value":true}';
    expect(fluidEvent(d("@game/events", ev))).toEqual({ kind: "event", name: "choose", node: "answer-yes", value: "true" });
    expect(fluidEvent(d("@game/input", '{"fluid":1,"kind":"event","node":"q","name":"typed","value":"a cat"}'))).toEqual({
      kind: "event",
      name: "typed",
      node: "q",
      value: "a cat",
      picked: "a cat",
    });
    expect(fluidEvent(d("@game/events", '{"fluid":1,"kind":"event","node":"go","name":"press"}'))).toEqual({
      kind: "event",
      name: "press",
      node: "go",
    });
  });

  it("reads the shell's ready and error", () => {
    expect(fluidEvent(d("@game/events", '{"fluid":1,"kind":"ready","rev":0}'))).toEqual({ kind: "ready" });
    expect(fluidEvent(d("@game/events", '{"fluid":1,"kind":"error"}'))).toEqual({ kind: "error" });
  });

  it("cuts a long value", () => {
    const e = fluidEvent(d("@game/input", JSON.stringify({ fluid: 1, kind: "event", node: "q", name: "typed", value: "x".repeat(100) })));
    expect(e?.kind === "event" && e.value).toHaveLength(80);
  });

  it("is null for another channel, a message without fluid, or a preview cut mid-JSON", () => {
    const ev = '{"fluid":1,"kind":"event","node":"n","name":"x"}';
    expect(fluidEvent(d("@game/done", ev))).toBeNull();
    expect(fluidEvent(d("@game/_runtime", ev))).toBeNull();
    expect(fluidEvent(d("events", ev))).toBeNull();
    expect(fluidEvent(d("@game/events", '{"kind":"event","node":"n","name":"x"}'))).toBeNull();
    expect(fluidEvent(d("@game/events", '{"fluid":1,"kind":"event","node":"q","name":"typed","value":"xxxx…'))).toBeNull();
  });
});

describe("publisher kind and payload (RFC HL Amendment 1, loomcycle 1.179)", () => {
  it("reads who published a delivery and its whole message", () => {
    const ev = delivery({
      channel: "@game/events",
      message_id: "m1",
      payload_preview: "{}",
      listener: true,
      wake: true,
      publisher_kind: "person",
      payload: { fluid: 1, kind: "event", node: "yes", name: "choose", value: true },
    });
    expect(deliveryFrom(ev)).toMatchObject({ publisherKind: "person", payload: { node: "yes" } });
  });

  it("leaves them out when an older runtime does not send them", () => {
    const d = deliveryFrom(delivery({ channel: "@job/done", message_id: "m1", payload_preview: "{}", listener: true }));
    expect(d).not.toHaveProperty("publisherKind");
    expect(d).not.toHaveProperty("payload");
  });

  it("reads a surface event from the whole message when the preview was cut", () => {
    const long = "x".repeat(300);
    const d = {
      messageId: "m",
      channel: "@game/input",
      preview: JSON.stringify({ fluid: 1, kind: "event", node: "q", name: "typed", value: long }).slice(0, 200) + "…",
      wake: false,
      payload: { fluid: 1, kind: "event", node: "q", name: "typed", value: long },
    };
    expect(fluidEvent(d)).toMatchObject({ kind: "event", name: "typed", node: "q" });
  });

  it("takes the control's label when the event carries one, as one plain line", () => {
    const d = { messageId: "m", channel: "@game/events", preview: "", wake: true, payload: { fluid: 1, kind: "event", node: "a-yes", name: "choose", value: true, label: " Yes\n" } };
    expect(fluidEvent(d)).toEqual({ kind: "event", node: "a-yes", name: "choose", value: "true", label: "Yes" });
  });
});

describe("shared surfaces (RFC IH, loomcycle 1.187)", () => {
  const base = { channel: "@plan/events", message_id: "m", listener: true, payload_preview: "{}" };

  it("reads who published, the role they held and who an agent acted for", () => {
    expect(deliveryFrom(delivery({ ...base, publisher_kind: "person", publisher: "bob", publisher_role: "participant" }))).toMatchObject({
      publisher: "bob",
      publisherRole: "participant",
    });
    expect(deliveryFrom(delivery({ ...base, publisher_kind: "agent", publisher: "_agent:run_9", publisher_role: "agent", acting_for: "bob" }))).toMatchObject({
      publisherKind: "agent",
      actingFor: "bob",
    });
  });

  const d = (extra: Partial<ChannelDelivery>): ChannelDelivery => ({ messageId: "m", channel: "@plan/events", preview: "", wake: true, ...extra });

  it("names the run's own person as you, a participant as themselves, and an agent member as an agent", () => {
    expect(deliveryAuthor(d({ publisherKind: "person", publisher: "ann" }))).toEqual({ kind: "you" });
    expect(deliveryAuthor(d({ publisherKind: "person", publisher: "ann", publisherRole: "owner" }))).toEqual({ kind: "you" });
    expect(deliveryAuthor(d({ publisherKind: "person", publisher: "bob", publisherRole: "participant" }))).toEqual({ kind: "member", who: "bob" });
    expect(deliveryAuthor(d({ publisherKind: "agent", publisherRole: "agent", actingFor: "bob" }))).toEqual({ kind: "agent", actingFor: "bob" });
  });

  it("names nobody for a program, a component or a subject, whatever the message claims", () => {
    expect(deliveryAuthor(d({ publisherKind: "app", publisherRole: "owner" }))).toBeNull();
    expect(deliveryAuthor(d({ publisherKind: "component", publisher: "bob", publisherRole: "participant" }))).toBeNull();
    expect(deliveryAuthor(d({ payload: { publisher_kind: "person" } }))).toBeNull();
  });

  it("reads the reserved publisher ids a transcript stores", () => {
    expect(storedPublisher("_person:bob")).toEqual({ kind: "person", id: "bob" });
    expect(storedPublisher("_component:bob")).toEqual({ kind: "component", id: "bob" });
    expect(storedPublisher("_agent:run_9")).toEqual({ kind: "agent", id: "run_9" });
    expect(storedPublisher("_person:")).toBeNull();
    expect(storedPublisher("person:bob")).toBeNull();
  });
});
