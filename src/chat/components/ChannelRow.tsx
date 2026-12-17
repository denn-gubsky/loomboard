import { useState } from "react";
import { BellRing, Cable, MousePointerClick, ServerCog } from "lucide-react";
import type { ChannelMessage } from "../lib/eventReducer";
import {
  channelSource,
  deliveryAuthor,
  fluidEvent,
  runtimeNotice,
  type ChannelDelivery,
  type DeliveryAuthor,
  type FluidEvent,
} from "../lib/channelDelivery";
import { useI18n } from "../i18n";
import type { ChatMessages } from "../i18n/en";

/** Messages the run took from its channels (RFC HL), one compact line each,
 *  expandable to the whole preview. The text is untrusted and shown as plain
 *  text, never Markdown. */
export default function ChannelRow({ message }: { message: ChannelMessage }) {
  const { t } = useI18n();
  return (
    <div className="msg channel" title={t.channel.untrusted}>
      {message.deliveries.map((d) => (
        <DeliveryLine key={d.messageId} delivery={d} t={t} />
      ))}
    </div>
  );
}

function DeliveryLine({ delivery, t }: { delivery: ChannelDelivery; t: ChatMessages }) {
  const [open, setOpen] = useState(false);
  const source = channelSource(delivery.channel);
  // Only the runtime's word makes a message the person's: `person` is set by
  // the core for an event from its own FluidUI page, which no program in the
  // workspace can publish as (RFC HM Amendment 1). A message's shape or its
  // channel's name proves nothing, so anything else keeps its source's label.
  // On a shared surface (RFC IH) the person may be someone else, or an agent
  // acting for them: the role the runtime recorded says which.
  const author = deliveryAuthor(delivery);
  const person = author !== null;
  const fluid = fluidEvent(delivery);
  const label = author
    ? authorLabel(author, source.kind === "app" ? source.workspace : undefined, t)
    : source.kind === "app"
      ? t.channel.fromApp(source.workspace, source.name)
      : source.kind === "runtime"
        ? t.channel.fromRuntime(source.workspace)
        : t.channel.fromChannel(source.name);
  // The whole message when the runtime sends it (1.179), else the preview.
  const text = delivery.payload !== undefined ? JSON.stringify(delivery.payload) : delivery.preview;
  const notice = source.kind === "runtime" ? runtimeNotice(text) : null;
  const summary = fluid
    ? person
      ? describePersonEvent(fluid, t)
      : describeFluid(fluid, t)
    : notice
      ? describeNotice(notice, t)
      : text;
  const body = delivery.payload !== undefined ? JSON.stringify(delivery.payload, null, 2) : delivery.preview;
  const Icon = fluid ? MousePointerClick : source.kind === "runtime" ? ServerCog : Cable;
  return (
    <div className={open ? "channel-line open" : "channel-line"}>
      <button
        type="button"
        className="channel-toggle"
        aria-expanded={open}
        title={open ? t.channel.collapse : t.channel.expand}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon size={13} className="channel-glyph" />
        <span className="channel-label">{label}</span>
        {delivery.wake && (
          <span className="channel-wake" title={t.channel.woke}>
            <BellRing size={12} />
          </span>
        )}
        <span className="channel-summary">{summary}</span>
      </button>
      {open && <pre className="channel-body">{body}</pre>}
    </div>
  );
}

function authorLabel(author: DeliveryAuthor, workspace: string | undefined, t: ChatMessages): string {
  switch (author.kind) {
    case "you":
      return workspace === undefined ? t.channel.you : t.channel.youInPage(workspace);
    case "member":
      return t.channel.memberInPage(author.who, workspace);
    case "agent":
      return t.channel.agentInPage(author.actingFor, workspace);
  }
}

function describeNotice(n: NonNullable<ReturnType<typeof runtimeNotice>>, t: ChatMessages): string {
  switch (n.notice) {
    case "exited":
      return t.channel.exited(n.server, n.exitCode);
    case "lost":
      return t.channel.lost;
    case "throttled":
      return t.channel.throttled(n.channel, n.dropped);
  }
}

function describeFluid(e: FluidEvent, t: ChatMessages): string {
  switch (e.kind) {
    case "event":
      return t.channel.fluidEvent(e.name, e.value);
    case "ready":
      return t.channel.fluidReady;
    case "error":
      return t.channel.fluidError;
  }
}

/** A person's event, under the label naming them: what they typed or picked,
 *  under the control's label ("Add a city: Lviv"); else the control's label
 *  ("choose: Yes"), else the event's name and value. A picked text that only
 *  repeats the label (a button whose value is its own name) is left out. */
function describePersonEvent(e: FluidEvent, t: ChatMessages): string {
  if (e.kind !== "event") return describeFluid(e, t);
  if (e.picked !== undefined && e.picked.toLowerCase() !== e.label?.toLowerCase()) {
    return t.channel.personEvent(e.label ?? e.name, e.picked);
  }
  return t.channel.personEvent(e.name, e.label ?? e.value);
}
