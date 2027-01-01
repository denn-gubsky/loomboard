import { Handle, Position, type NodeProps } from "@xyflow/react";
import { VARIABLE_HANDLE, VARIABLE_SIDE, type VariableFlowData } from "../lib/flow";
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

/** Off the middle, which on each side belongs to one direction: a line in and
 *  a line out on the same side then stay two. */
const ANCHORS = [
  { id: VARIABLE_SIDE.in.top, type: "target", position: Position.Top, style: { left: "25%" } },
  { id: VARIABLE_SIDE.in.right, type: "target", position: Position.Right, style: { top: "25%" } },
  { id: VARIABLE_SIDE.in.bottom, type: "target", position: Position.Bottom, style: { left: "25%" } },
  { id: VARIABLE_SIDE.out.right, type: "source", position: Position.Right },
  { id: VARIABLE_SIDE.out.bottom, type: "source", position: Position.Bottom },
  { id: VARIABLE_SIDE.out.left, type: "source", position: Position.Left, style: { top: "75%" } },
] as const;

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
      {/* The other sides, for a state that stands there: anchors only. */}
      {ANCHORS.map((a) => (
        <Handle key={a.id} {...a} className="lb-wf-handle lb-wf-handle--variable" isConnectable={false} />
      ))}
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
