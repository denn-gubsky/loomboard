import { Handle, Position, type NodeProps } from "@xyflow/react";
import { BINDING_HANDLE, BINDING_SIDE, type BindingFlowData } from "../lib/flow";
import { useWorkflowI18n } from "../i18n";

// A Document or Memory a team's prompts pull in (RFC CZ P3), drawn below the
// states it feeds.
//
// The face answers what the prompt text hides: WHAT the agent actually
// receives. A whole document by path is not inlined — the runtime renders a
// directive naming the tool and path, and the agent reads it live (RFC CY
// Amendment B) — so the face says so, rather than letting it look like a
// truncated or failed expansion. An unknown memory section renders empty.

export function BindingNode({ data, selected }: NodeProps) {
  const { t } = useWorkflowI18n();
  const { view } = data as unknown as BindingFlowData;
  const readers = [...new Set(view.readers.map((r) => r.state))];

  const classes = [
    "lb-wf-node",
    "lb-wf-node--binding",
    `lb-wf-node--binding-${view.kind}`,
    selected ? "is-selected" : "",
    view.unknownVariant ? "has-error" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const delivered =
    view.kind === "document"
      ? view.delivery === "directive"
        ? t.node.binding.directive
        : t.node.binding.inlined
      : view.ref.startsWith("key:")
        ? t.node.binding.memoryEntry
        : view.ref.startsWith("search:")
          ? t.node.binding.memorySearch
          : t.node.binding.memorySection;

  return (
    <div className={classes} data-testid={`binding-${view.kind}-${view.ref}`}>
      <div className="lb-wf-node__head">
        <span className="lb-wf-node__title" title={view.ref}>
          {view.ref}
        </span>
        <span className="lb-wf-node__kind">{t.node.binding.kinds[view.kind]}</span>
      </div>
      <div className="lb-wf-node__body">
        <div className="lb-wf-node__meta">{delivered}</div>
        <div className="lb-wf-node__meta">
          {readers.length ? t.node.readBy(readers.length) : t.node.binding.notWired}
        </div>
        {view.templated && (
          <div className="lb-wf-node__meta" title={t.node.binding.perRunTitle}>
            {t.node.binding.perRun}
          </div>
        )}
        {view.unknownVariant && (
          <div className="lb-wf-finding lb-wf-finding--error">
            {t.node.binding.unknownMemory}
          </div>
        )}
      </div>
      <Handle
        id={BINDING_HANDLE.out}
        type="source"
        position={Position.Top}
        className="lb-wf-handle lb-wf-handle--binding"
      />
      {/* The other sides, for a state that stands there: anchors only. */}
      <Handle id={BINDING_SIDE.right} type="source" position={Position.Right} className="lb-wf-handle" isConnectable={false} />
      <Handle id={BINDING_SIDE.bottom} type="source" position={Position.Bottom} className="lb-wf-handle" isConnectable={false} />
      <Handle id={BINDING_SIDE.left} type="source" position={Position.Left} className="lb-wf-handle" isConnectable={false} />
    </div>
  );
}
