import { Handle, Position, type NodeProps } from "@xyflow/react";
import { VARIABLE_HANDLE, type VariableFlowData } from "../lib/flow";
import type { VariableSource } from "../lib/variables";
import { useWorkflowI18n } from "../i18n";
import { en, type WorkflowMessages } from "../i18n/en";

// A team variable (RFC CZ "Data nodes"): a named value with a source, drawn
// below the states. The face says where the value comes from — which is what
// decides whether Start asks for it — and how many nodes read it.

export function sourceLabel(s: VariableSource, t: WorkflowMessages = en): string {
  const v = t.node.variable;
  if (s.kind === "declared") return s.value ? v.default(s.value) : v.defaultEmpty;
  if (s.kind === "start") return v.fromStartForm;
  if (s.kind === "set") return v.setBy(s.state);
  return v.from(s.state, s.path || undefined);
}

export function VariableNode({ data, selected }: NodeProps) {
  const { t } = useWorkflowI18n();
  const { view } = data as unknown as VariableFlowData;
  const readers = new Set(view.readers.map((r) => r.state)).size;
  const unset = view.sources.length === 0;
  const classes = ["lb-wf-node", "lb-wf-node--variable", selected ? "is-selected" : "", unset ? "is-unset" : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classes} data-testid={`variable-${view.name}`}>
      <Handle
        id={VARIABLE_HANDLE.in}
        type="target"
        position={Position.Left}
        className="lb-wf-handle lb-wf-handle--variable"
        isConnectable={false}
      />
      <div className="lb-wf-node__head">
        <span className="lb-wf-node__title" title={`\${var.${view.name}}`}>
          {`\${var.${view.name}}`}
        </span>
        <span className="lb-wf-node__kind">{t.node.variable.kind}</span>
      </div>
      <div className="lb-wf-node__body">
        {view.sources.map((s, i) => (
          <div key={i} className="lb-wf-node__meta">
            {sourceLabel(s, t)}
          </div>
        ))}
        {unset && <div className="lb-wf-finding lb-wf-finding--info">{t.node.variable.unset}</div>}
        <div className="lb-wf-node__meta">
          {t.node.readBy(readers)}
        </div>
      </div>
      <Handle
        id={VARIABLE_HANDLE.out}
        type="source"
        position={Position.Top}
        className="lb-wf-handle lb-wf-handle--variable"
      />
    </div>
  );
}
