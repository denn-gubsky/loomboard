// Messages a run takes from channels it listens to (RFC HL). A workspace's
// program publishes on the workspace's own channels (`@<workspace>/<name>`),
// the runtime posts notices on `@<workspace>/_runtime`, and an agent may also
// listen to an ordinary channel its definition allows. Each delivery reaches
// the stream as a `channel_delivery` with `listener: true`; a plain
// `channel_delivery` (a subscribe by a tool call) is an audit line, not input.
//
// Everything a delivery carries is untrusted: a model-written program, or
// whoever may publish on the channel, chose the text. It is shown as plain
// text, never as Markdown or a link.

import type { ChatEvent } from "./events";

/** One delivered message as the chat shows it. */
export interface ChannelDelivery {
  messageId: string;
  /** The channel as the run names it: `@sim/done`, or an ordinary name. */
  channel: string;
  /** The first 200 characters of the message, as loomcycle sends them. */
  preview: string;
  /** Whether the run listens with wake: such a message may start a turn. */
  wake: boolean;
}

/** Who a channel's messages come from, read from its name. loomcycle's event
 *  names no publisher (gap G40), so an ordinary channel stays "channel". */
export type ChannelSource =
  | { kind: "app"; workspace: string; name: string }
  | { kind: "runtime"; workspace: string }
  | { kind: "channel"; name: string };

export function channelSource(channel: string): ChannelSource {
  const m = /^@([^/]+)\/(.+)$/.exec(channel);
  if (!m) return { kind: "channel", name: channel };
  const [, workspace, name] = m;
  if (name === "_runtime") return { kind: "runtime", workspace };
  return { kind: "app", workspace, name };
}

/** A runtime notice on `@<workspace>/_runtime` (loomcycle wsspec/notices.go). */
export type RuntimeNotice =
  | { notice: "exited"; server?: string; exitCode?: number }
  | { notice: "lost" }
  | { notice: "throttled"; channel?: string; dropped?: number };

/** Read a runtime notice from a delivery's preview. Fields are read one by
 *  one, not with JSON.parse: an `exited` notice carries up to 2 KiB of the
 *  server's output after its code, so its 200-character preview is cut JSON.
 *  The fields we show come before the output. Null when it names no notice
 *  we know. */
export function runtimeNotice(preview: string): RuntimeNotice | null {
  const notice = stringField(preview, "notice");
  switch (notice) {
    case "exited":
      return { notice, server: stringField(preview, "server"), exitCode: numberField(preview, "exit_code") };
    case "lost":
      return { notice };
    case "throttled":
      return { notice, channel: stringField(preview, "channel"), dropped: numberField(preview, "dropped") };
    default:
      return null;
  }
}

function stringField(json: string, key: string): string | undefined {
  const m = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(json);
  if (!m) return undefined;
  try {
    return JSON.parse(`"${m[1]}"`) as string;
  } catch {
    return undefined;
  }
}

function numberField(json: string, key: string): number | undefined {
  const m = new RegExp(`"${key}"\\s*:\\s*(-?\\d+)`).exec(json);
  return m ? Number(m[1]) : undefined;
}

/** The delivery a listener's `channel_delivery` carries; null for any other
 *  event, and for a subscribe's audit line. */
export function deliveryFrom(ev: ChatEvent): ChannelDelivery | null {
  if (ev.type !== "channel_delivery") return null;
  const c = ev.channel;
  if (!c || !c.listener || !c.channel || !c.message_id) return null;
  return {
    messageId: c.message_id,
    channel: c.channel,
    preview: c.payload_preview ?? "",
    wake: Boolean(c.wake),
  };
}

/** Whether an event that arrives while the chat shows no turn in progress
 *  means one has begun: a waking delivery, or the model's output. A parked
 *  run can now start a turn by itself (a waking channel message), and a turn
 *  can come from the same conversation open elsewhere; neither went through
 *  this tab's send. */
export function startsTurn(ev: ChatEvent): boolean {
  switch (ev.type) {
    case "text":
    case "thinking":
    case "tool_call":
      return true;
    case "channel_delivery": {
      const d = deliveryFrom(ev);
      return d !== null && d.wake;
    }
    default:
      return false;
  }
}

/** What the person did in a FluidUI surface (RFC HM §1, §4), read from a
 *  delivery on the surface's `events` (wakes) or `input` (waits) channel:
 *  `{fluid: 1, kind, rev, node, name, value}` from the surface's shell. The
 *  event names the node and the value, not the control's label, which only
 *  the stored tree holds. Null when the delivery is not one, or its preview
 *  is cut JSON (a long value; gap G41). */
export type FluidEvent =
  | { kind: "event"; name: string; node: string; value?: string }
  | { kind: "ready" }
  | { kind: "error" };

const FLUID_CHANNELS = new Set(["events", "input"]);
const MAX_VALUE = 80;

export function fluidEvent(d: ChannelDelivery): FluidEvent | null {
  const source = channelSource(d.channel);
  if (source.kind !== "app" || !FLUID_CHANNELS.has(source.name)) return null;
  let m: unknown;
  try {
    m = JSON.parse(d.preview);
  } catch {
    return null;
  }
  if (!m || typeof m !== "object" || Array.isArray(m)) return null;
  const o = m as Record<string, unknown>;
  if (o.fluid !== 1) return null;
  if (o.kind === "ready" || o.kind === "error") return { kind: o.kind };
  if (o.kind !== "event" || typeof o.name !== "string" || typeof o.node !== "string") return null;
  return o.value === undefined
    ? { kind: "event", name: o.name, node: o.node }
    : { kind: "event", name: o.name, node: o.node, value: valueText(o.value) };
}

function valueText(v: unknown): string {
  const s = typeof v === "string" ? v : JSON.stringify(v) ?? "";
  return s.length > MAX_VALUE ? s.slice(0, MAX_VALUE - 1) + "…" : s;
}
