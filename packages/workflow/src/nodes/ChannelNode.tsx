import { Handle, Position, type NodeProps } from "@xyflow/react";
import { CHANNEL_HANDLE, type ChannelFlowData } from "../lib/flow";
import { channelBacklog } from "../lib/channelNodes";
import { useWorkflowI18n } from "../i18n";

// A channel the team names, drawn as the junction its data edges run through.
//
// The face says what an operator would otherwise find out only when a run did
// not start: whether the channel is declared at all, whether the team's ACL
// grants the side each node needs, whether it is HELD, whether hooks gate
// every message, and how much of what is stored a reader can actually see.
// Everything here is read-only — the channel is a ChannelDef outside the
// TeamDef (decision C11) and is edited where it lives.

export function ChannelNode({ data, selected }: NodeProps) {
  const { t } = useWorkflowI18n();
  const { view } = data as unknown as ChannelFlowData;
  const { info, grants, declared } = view;

  const missing = (["publish", "subscribe"] as const).filter((s) => grants[s] === false);
  const problems = missing.length > 0 || declared === false;
  const backlog = channelBacklog(info, t);
  const hooks = info?.hooks ?? [];

  const classes = [
    "lb-wf-node",
    "lb-wf-node--channelref",
    selected ? "is-selected" : "",
    problems ? "has-error" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classes} data-testid={`channel-${view.channel}`}>
      <Handle
        id={CHANNEL_HANDLE.in}
        type="target"
        position={Position.Left}
        className="lb-wf-handle lb-wf-handle--data"
      />
      <div className="lb-wf-node__head">
        <span className="lb-wf-node__title" title={view.channel}>
          {view.channel}
        </span>
        <span className="lb-wf-node__kind">{t.node.channel.kind}</span>
      </div>
      <div className="lb-wf-node__body">
        {!view.wired && (
          <div className="lb-wf-node__meta" title={t.node.channel.notWiredTitle}>
            {t.node.channel.notWired}
          </div>
        )}
        <div className="lb-wf-node__meta">
          {view.publishers.length} → {view.readers.length}
          {view.publishers.length > 1 ? ` · ${t.node.channel.fanIn}` : ""}
          {info?.scope ? ` · ${info.scope}` : ""}
        </div>
        {backlog && <div className="lb-wf-node__meta">{backlog}</div>}
        {info?.hold && (
          <div className="lb-wf-node__meta lb-wf-node__warn" title={t.node.channel.heldTitle}>
            {t.node.channel.held}
          </div>
        )}
        {hooks.length > 0 && (
          <div className="lb-wf-node__meta lb-wf-node__hooks" title={hooks.join("\n")}>
            {t.node.channel.hooksGate(hooks.length)}
          </div>
        )}
        {declared === false && (
          <div className="lb-wf-finding lb-wf-finding--error">
            {t.node.channel.undeclared}
          </div>
        )}
        {missing.length > 0 && (
          <div className="lb-wf-finding lb-wf-finding--error">
            {t.node.channel.notGranted(missing.join(t.inspector.or))}
          </div>
        )}
      </div>
      <Handle
        id={CHANNEL_HANDLE.out}
        type="source"
        position={Position.Right}
        className="lb-wf-handle lb-wf-handle--data"
      />
    </div>
  );
}
