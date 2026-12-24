import { memo, useEffect, useState, type CSSProperties } from "react";
import { pulseLabel, type WalkView } from "./lib/runs";
import { formatDuration, isWalkLive, packRuns, traceOf, traceTicks, type TraceLane, type TraceRun, type TraceSpan, type WalkTrace } from "./lib/trace";
import { useWorkflowI18n, type WorkflowI18n } from "./i18n";

// The walk as a timeline: a lane per state, a bar per run, one time axis
// (lib/trace.ts decides what goes where). Presentational, so a host can draw a
// walk's trace away from the canvas.
//
// Agent and state names are runtime text: shown as text and attributes only.

/** What one run spent. Either count may be missing. */
export interface RunUsage {
  inputTokens?: number;
  outputTokens?: number;
}

export interface RunTraceProps {
  view: WalkView;
  /** The instant a live walk is drawn up to, in epoch ms. Absent: the clock,
   *  read again every second while the walk is live. */
  now?: number;
  /** Its lane is highlighted. */
  selectedState?: string;
  /** A run was picked. `state` is empty for a run that names none. */
  onSelect?: (state: string, runId: string) => void;
  /** Tokens by run id, for the runs whose usage is known. */
  usage?: ReadonlyMap<string, RunUsage>;
  /** The lanes alone, for a card: no summary and no axis. */
  compact?: boolean;
  /** Outside a canvas only, where nothing else sets the theme. Defaults to the
   *  nearest ancestor's data-theme. */
  theme?: "light" | "dark";
}

/** The least a bar takes up, as a share of the axis: a run of a second in a
 *  walk of an hour must still be there to click. The stylesheet's min-width
 *  covers a narrow card. */
const MIN_SHARE = 0.01;
/** A label past this share of the axis would run out of the trace. */
const LAST_LABEL = 0.93;

/** The clock, re-read each second while `ticking`. */
function useClock(ticking: boolean): number {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!ticking) return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [ticking]);
  return Date.now();
}

export const RunTrace = memo(function RunTrace({ view, now, selectedState, onSelect, usage, compact, theme }: RunTraceProps) {
  const { t } = useWorkflowI18n();
  const clock = useClock(now === undefined && isWalkLive(view));
  const trace = traceOf(view, now ?? clock);
  const { bounds, lanes } = trace;
  return (
    <section
      className={`lb-wf-trace${compact ? " lb-wf-trace--compact" : ""}`}
      aria-label={t.trace.title}
      data-theme={theme}
      data-testid="run-trace"
    >
      {!compact && <Summary trace={trace} usage={usage} />}
      {lanes.length === 0 ? (
        <p className="lb-wf-trace__empty">{t.trace.empty}</p>
      ) : (
        <div className="lb-wf-trace__lanes">
          {!compact && bounds && <Axis bounds={bounds} />}
          {lanes.map((lane) => (
            <Lane
              key={lane.state}
              lane={lane}
              bounds={bounds}
              selected={selectedState !== undefined && lane.state === selectedState}
              onSelect={onSelect}
              usage={usage}
            />
          ))}
        </div>
      )}
    </section>
  );
});

function Summary({ trace, usage }: { trace: WalkTrace; usage?: ReadonlyMap<string, RunUsage> }) {
  const { t } = useWorkflowI18n();
  const { bounds, phase, counts, live } = trace;
  const known = trace.lanes.flatMap((l) => l.runs.flatMap((r) => usage?.get(r.runId) ?? []));
  const spent = t.runs.tokens(
    known.reduce((n, u) => n + (u.inputTokens ?? 0), 0),
    known.reduce((n, u) => n + (u.outputTokens ?? 0), 0),
  );
  return (
    <div className="lb-wf-trace__summary" data-testid="trace-summary">
      {phase && <strong className={`lb-wf-trace__status lb-wf-trace__status--${phase}`}>{t.runs.phases[phase] ?? phase}</strong>}
      {bounds && <span>{formatDuration(bounds.end - bounds.start, t)}</span>}
      {counts.total > 0 && <span>{pulseLabel(counts, t)}</span>}
      {known.length > 0 && (
        <span title={t.trace.tokensTitle}>
          {/* A total only once nothing more can be added to it. */}
          {!live && known.length === counts.total ? t.trace.tokens(spent) : t.trace.tokensSoFar(spent, known.length, counts.total)}
        </span>
      )}
    </div>
  );
}

function Axis({ bounds }: { bounds: TraceSpan }) {
  const { t } = useWorkflowI18n();
  const span = bounds.end - bounds.start;
  return (
    // Each bar says its own times; read out, the scale would only be noise.
    <div className="lb-wf-trace__axis" aria-hidden="true">
      <div className="lb-wf-trace__track">
        {traceTicks(span)
          .filter((ms) => ms === 0 || ms / span <= LAST_LABEL)
          .map((ms) => (
            <span key={ms} className="lb-wf-trace__tick" style={{ left: share(ms, span) }}>
              {ms === 0 ? t.trace.duration.seconds(0) : formatDuration(ms, t)}
            </span>
          ))}
      </div>
    </div>
  );
}

const share = (ms: number, span: number) => `${span > 0 ? (100 * ms) / span : 0}%`;

function Lane({
  lane,
  bounds,
  selected,
  onSelect,
  usage,
}: {
  lane: TraceLane;
  bounds?: TraceSpan;
  selected: boolean;
  onSelect?: RunTraceProps["onSelect"];
  usage?: ReadonlyMap<string, RunUsage>;
}) {
  const i18n = useWorkflowI18n();
  const { t } = i18n;
  const name = lane.state || t.trace.noState;
  const span = bounds ? bounds.end - bounds.start : 0;
  const lines = bounds ? packRuns(lane.runs, bounds, span * MIN_SHARE) : new Map<string, number>();
  const height = Math.max(0, ...[...lines.values()].map((n) => n + 1));
  const untimed = lane.runs.filter((r) => !r.bar);
  const button = (r: TraceRun) => ({
    type: "button" as const,
    "aria-label": runName(name, r, i18n),
    title: runTitle(r, usage?.get(r.runId), i18n),
    onClick: () => onSelect?.(lane.state, r.runId),
    "data-testid": `trace-run-${r.runId}`,
  });
  return (
    <div
      className={`lb-wf-trace__lane${selected ? " is-selected" : ""}`}
      role="group"
      aria-label={name}
      aria-current={selected || undefined}
      data-testid={`trace-lane-${lane.state}`}
    >
      <span className="lb-wf-trace__label" title={name}>
        {name}
      </span>
      <div>
        {bounds && height > 0 && (
          <div className="lb-wf-trace__track" style={{ "--lb-wf-trace-lines": height } as CSSProperties}>
            {lane.runs.map(
              (r) =>
                r.bar && (
                  <button
                    key={r.runId}
                    {...button(r)}
                    className={`lb-wf-trace__bar lb-wf-trace__bar--${r.phase}${r.bar.live && r.phase === "running" ? " is-moving" : ""}`}
                    style={
                      {
                        "--lb-wf-trace-at": share(r.bar.start - bounds.start, span),
                        "--lb-wf-trace-long": share(r.bar.end - r.bar.start, span),
                        "--lb-wf-trace-line": lines.get(r.runId),
                      } as CSSProperties
                    }
                  />
                ),
            )}
          </div>
        )}
        {untimed.length > 0 && (
          <div className="lb-wf-trace__untimed">
            {untimed.map((r) => (
              <button key={r.runId} {...button(r)} className={`lb-wf-trace__chip lb-wf-trace__chip--${r.phase}`}>
                {t.trace.chip(r.ordinal)}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function durationText(r: TraceRun, { t }: WorkflowI18n): string {
  if (!r.bar) return t.trace.timeUnknown;
  const ms = r.bar.end - r.bar.start;
  // Seen only once it had ended: "0 ms" would be a claim nobody made.
  return r.bar.startSeen && !r.bar.live && ms === 0 ? t.trace.durationUnknown : formatDuration(ms, t);
}

function runName(state: string, r: TraceRun, i18n: WorkflowI18n): string {
  const { t } = i18n;
  return t.trace.run(state, r.ordinal, t.runs.phases[r.phase] ?? r.phase, durationText(r, i18n));
}

function runTitle(r: TraceRun, usage: RunUsage | undefined, i18n: WorkflowI18n): string {
  const { t, locale } = i18n;
  const where = [r.visit ? t.runs.visit(r.visit) : "", r.waveIndex !== undefined ? `#${r.waveIndex + 1}` : ""].filter(Boolean).join(" · ");
  return [
    r.agent,
    where,
    r.bar ? `${clockTime(r.bar.start, locale)} – ${r.bar.live ? t.trace.now : clockTime(r.bar.end, locale)}` : "",
    durationText(r, i18n),
    r.bar?.startSeen ? t.trace.startSeen : "",
    usage ? t.runs.tokens(usage.inputTokens ?? 0, usage.outputTokens ?? 0) : "",
    r.subAgents ? t.trace.subAgents(r.subAgents) : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function clockTime(ms: number, locale: string): string {
  try {
    return new Date(ms).toLocaleTimeString(locale);
  } catch {
    // The pack is found for "ru_RU" too, which Intl refuses.
    return new Date(ms).toLocaleTimeString();
  }
}
