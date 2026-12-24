import { Handle, Position, type NodeProps } from "@xyflow/react";
import { AGENT_HANDLE, type AgentFlowData } from "../lib/flow";
import { RunLines } from "./RunLines";
import { useWorkflowI18n } from "../i18n";

// The agent a Starter dispatches, drawn in the data row between the Starter
// and the channel its results go to (C2 amended). It is the Starter's fan-out,
// not a state: selecting it selects the Starter, and its runs — the Starter's
// runs — are counted HERE, because this is what runs. For the same reason the
// Starter's transitions leave from here: the Starter only dispatches; the
// runs hold the output (RFC DI / DJ).

export function AgentNode({ data, selected }: NodeProps) {
  const { t } = useWorkflowI18n();
  const { view, pulse, held, progress, lines } = data as unknown as AgentFlowData;
  const classes = [
    "lb-wf-node",
    "lb-wf-node--agentref",
    selected ? "is-selected" : "",
    view.agents.length ? "" : "has-error",
    progress ? `is-${progress}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classes} data-testid={`agent-${view.state}`}>
      <Handle
        id={AGENT_HANDLE.in}
        type="target"
        position={Position.Left}
        className="lb-wf-handle lb-wf-handle--data"
        isConnectable={false}
      />
      <div className="lb-wf-node__head">
        <span className="lb-wf-node__title" title={view.agents.join(", ") || t.node.noAgentShort}>
          {view.agents.length ? view.agents.join(", ") : <em>{t.node.noAgent}</em>}
        </span>
        <span className="lb-wf-node__kind">{t.node.kinds.agent}</span>
      </div>
      <div className="lb-wf-node__body">
        <div className="lb-wf-node__meta">{t.node.runBy(view.state)}</div>
        {pulse && (
          <div className={`lb-wf-node__pulse${held ? " lb-wf-node__pulse--held" : ""}`} data-testid={`pulse-${view.state}`}>
            {pulse}
          </div>
        )}
        {lines && <RunLines lines={lines} testId={`lines-${view.state}`} />}
      </div>
      {/* The Starter's transitions leave here: its outcome is these runs'
          results. A drag from it to a state adds one (lib/channelWiring.ts). */}
      <Handle
        id={AGENT_HANDLE.control}
        type="source"
        position={Position.Bottom}
        className="lb-wf-handle lb-wf-handle--loop"
      />
      {/* Results leave here: a drag from this handle to a channel sets the
          Starter's sink (lib/channelWiring.ts). */}
      <Handle
        id={AGENT_HANDLE.out}
        type="source"
        position={Position.Right}
        className="lb-wf-handle lb-wf-handle--data"
      />
    </div>
  );
}
