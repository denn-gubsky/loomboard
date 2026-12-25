import type { CanvasEdge, CanvasModel, CanvasNode } from "../lib/model";
import { edgeLimit, exhaustTargets, stateLimit, type LoopLimit } from "../lib/limits";
import { useWorkflowI18n } from "../i18n";

// A state's loop limits (loomcycle 1.192): how often one walk may enter it,
// how often it may take each transition out of it, and where the walk goes
// when a number is used up. Shown under the state's fields, because the canvas
// has no editor for a transition by itself.

export interface LimitsPanelProps {
  model: CanvasModel;
  node: CanvasNode;
  disabled?: boolean;
  onStateLimit: (limit: LoopLimit) => void;
  /** `index` is the transition's place in the model's list. */
  onEdgeLimit: (index: number, limit: LoopLimit) => void;
}

const MAX = 1000;

export function LimitsPanel({ model, node, disabled, onStateLimit, onEdgeLimit }: LimitsPanelProps) {
  const { t } = useWorkflowI18n();
  const own = stateLimit(node);
  const team = typeof model.source.max_iterations === "number" && model.source.max_iterations > 0 ? model.source.max_iterations : 10;
  const out = model.edges.map((e, index) => ({ e, index })).filter(({ e }) => e.from === node.id);

  return (
    <section className="lb-wf-limits" aria-label={t.limits.title} data-testid="limits">
      <h4 className="lb-wf-limits__title">{t.limits.title}</h4>
      <div className="lb-wf-limits__name">{t.limits.state}</div>
      <div className="lb-wf-limits__row">
        <Count
          label={t.limits.entries}
          hint={t.limits.entriesHint}
          placeholder={String(team)}
          value={own.max}
          disabled={disabled}
          onChange={(max) => onStateLimit({ ...own, max })}
        />
        <Route
          label={t.limits.entriesRoute(node.id)}
          value={own.onExhausted}
          targets={exhaustTargets(model, [node.id])}
          disabled={disabled}
          onChange={(onExhausted) => onStateLimit({ ...own, onExhausted })}
        />
      </div>
      {out.map(({ e, index }) => (
        <EdgeRow key={`${index}:${e.on}`} model={model} edge={e} disabled={disabled} onChange={(l) => onEdgeLimit(index, l)} />
      ))}
    </section>
  );
}

function EdgeRow({ model, edge, disabled, onChange }: { model: CanvasModel; edge: CanvasEdge; disabled?: boolean; onChange: (l: LoopLimit) => void }) {
  const { t } = useWorkflowI18n();
  const limit = edgeLimit(edge);
  const name = `${edge.on} → ${edge.to}`;
  return (
    <div className="lb-wf-limits__edge">
      <div className="lb-wf-limits__name">{name}</div>
      <div className="lb-wf-limits__row">
        <Count
          label={t.limits.takes(name)}
          hint={t.limits.takesHint}
          placeholder={t.limits.noLimit}
          value={limit.max}
          disabled={disabled}
          onChange={(max) => onChange({ ...limit, max })}
        />
        <Route
          label={t.limits.takesRoute(name)}
          value={limit.onExhausted}
          targets={exhaustTargets(model, [edge.to])}
          // A route without a number is never used, and the runtime refuses it.
          disabled={disabled || !limit.max}
          onChange={(onExhausted) => onChange({ ...limit, onExhausted })}
        />
      </div>
    </div>
  );
}

function Count(p: { label: string; hint: string; placeholder: string; value?: number; disabled?: boolean; onChange: (n?: number) => void }) {
  return (
    <input
      type="number"
      className="lb-wf-input lb-wf-limits__count"
      aria-label={p.label}
      title={p.hint}
      min={1}
      max={MAX}
      placeholder={p.placeholder}
      value={p.value ?? ""}
      disabled={p.disabled}
      onChange={(e) => {
        const n = Math.floor(Number(e.target.value));
        p.onChange(e.target.value.trim() && n >= 1 ? Math.min(n, MAX) : undefined);
      }}
    />
  );
}

function Route(p: { label: string; value?: string; targets: string[]; disabled?: boolean; onChange: (state?: string) => void }) {
  const { t } = useWorkflowI18n();
  // A route the definition already has is offered even when it cannot be
  // taken, so opening the panel does not look like it was cleared.
  const options = p.value && !p.targets.includes(p.value) ? [p.value, ...p.targets] : p.targets;
  return (
    <select
      className="lb-wf-input lb-wf-limits__route"
      aria-label={p.label}
      title={t.limits.routeHint}
      value={p.value ?? ""}
      disabled={p.disabled}
      onChange={(e) => p.onChange(e.target.value || undefined)}
    >
      <option value="">{t.limits.stop}</option>
      {options.map((id) => (
        <option key={id} value={id}>
          {t.limits.goTo(id)}
        </option>
      ))}
    </select>
  );
}
