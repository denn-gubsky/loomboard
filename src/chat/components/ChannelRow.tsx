import { useState } from "react";
import { BellRing, Cable, MousePointerClick, ServerCog } from "lucide-react";
import type { ChannelMessage } from "../lib/eventReducer";
import { channelSource, fluidEvent, runtimeNotice, type ChannelDelivery, type FluidEvent } from "../lib/channelDelivery";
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
  // A FluidUI page event is read out, but stays the app's: any program in
  // the workspace can publish this shape, and the event names no publisher
  // (gap G40), so nothing here may claim the person did it.
  const fluid = fluidEvent(delivery);
  const label =
    source.kind === "app"
      ? t.channel.fromApp(source.workspace, source.name)
      : source.kind === "runtime"
        ? t.channel.fromRuntime(source.workspace)
        : t.channel.fromChannel(source.name);
  const notice = source.kind === "runtime" ? runtimeNotice(delivery.preview) : null;
  const summary = fluid ? describeFluid(fluid, t) : notice ? describeNotice(notice, t) : delivery.preview;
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
      {open && <pre className="channel-body">{delivery.preview}</pre>}
    </div>
  );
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
