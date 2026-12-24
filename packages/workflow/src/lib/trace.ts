import { en, type WorkflowMessages } from "../i18n/en";
import { instantMs, isTerminal, rowPhase, rowsForState, visitNumbers, type RowPhase, type StatePulse, type WalkRunRow, type WalkView } from "./runs";

// The walk as a timeline: when each run worked, and for how long.
//
// Read from the walk view alone (lib/runs.ts), which holds identity, status
// and instants — so a reload draws the same trace. What cannot be placed on
// the axis is returned flagged, never given a made-up position.
//
// Pure: no React, no network.

/** A stretch of time, as epoch milliseconds. */
export interface TraceSpan {
  start: number;
  end: number;
}

export interface TraceRun {
  runId: string;
  agent: string;
  phase: RowPhase;
  /** The run's place among its state's runs, from 1. */
  ordinal: number;
  /** Its state's visit, counted within the state (visitNumbers). */
  visit?: number;
  waveIndex?: number;
  /** How many runs it started itself. */
  subAgents: number;
  /** When it worked. Absent when its times cannot be read. */
  bar?: TraceBar;
}

export interface TraceBar extends TraceSpan {
  /** Still going, so `end` is only "now". */
  live: boolean;
  /** No source named the start: it is the first instant the run was seen, and
   *  the run may have started earlier. */
  startSeen: boolean;
}

export interface TraceLane {
  /** The state's id; empty for runs that name no state. */
  state: string;
  runs: TraceRun[];
}

export interface WalkTrace {
  /** Absent until anything in the walk has a readable instant. */
  bounds?: TraceSpan;
  /** The walk is still going: `bounds.end` moves with the clock. */
  live: boolean;
  /** The walk's own phase, once its row was seen. */
  phase?: RowPhase;
  /** States in the order they first started; those with no known time last. */
  lanes: TraceLane[];
  /** Every member run by phase. */
  counts: StatePulse;
}

const readable = (ms: number): number | undefined => (Number.isFinite(ms) ? ms : undefined);
const at = (ts: string | undefined) => (ts ? readable(instantMs(ts)) : undefined);
const least = (xs: readonly (number | undefined)[]): number | undefined => {
  const known = xs.filter((x) => x !== undefined);
  return known.length ? known.reduce((a, b) => Math.min(a, b)) : undefined;
};

const seenAt = (r: WalkRunRow) => least([at(r.firstSeenAt), at(r.ts)]);
/** The named start, but not one later than the run was already seen at: the
 *  stream writes whole seconds and the listing fractions, so a start learnt
 *  late would otherwise push a drawn bar to the right. */
const startOf = (r: WalkRunRow) => least([at(r.startedAt), seenAt(r)]);

/** Whether the walk is still going. Without the walk's own row, whether any
 *  run of it is. */
export function isWalkLive(view: WalkView): boolean {
  if (view.walk) return !isTerminal(view.walk.status);
  return [...view.members.values()].some((r) => !isTerminal(r.status));
}

export function traceOf(view: WalkView, now: number): WalkTrace {
  const members = [...view.members.values()];
  const live = isWalkLive(view);
  // A browser clock behind the server's must not end the walk before what the
  // server already reported.
  const clock = [view.walk, ...members].reduce((ms, r) => Math.max(ms, (r && at(r.ts)) ?? ms), now);

  const subAgents = new Map<string, number>();
  for (const c of view.children?.values() ?? []) {
    if (c.parentRunId) subAgents.set(c.parentRunId, (subAgents.get(c.parentRunId) ?? 0) + 1);
  }
  const barOf = (r: WalkRunRow): TraceBar | undefined => {
    const start = startOf(r);
    const going = !isTerminal(r.status);
    const end = going ? clock : at(r.ts);
    if (start === undefined || end === undefined) return undefined;
    return { start, end: Math.max(start, end), live: going, startSeen: at(r.startedAt) === undefined };
  };

  const counts: StatePulse = { total: 0, running: 0, held: 0, waiting: 0, completed: 0, failed: 0, rejected: 0, cancelled: 0 };
  for (const r of members) {
    counts.total++;
    counts[rowPhase(r)]++;
  }

  const lanes = [...new Set(members.map((r) => r.state ?? ""))].map((state): TraceLane => {
    const rows = state ? rowsForState(view, state) : members.filter((r) => !r.state);
    const visits = visitNumbers(rows);
    return {
      state,
      runs: rows.map((r, i) => ({
        runId: r.runId,
        agent: r.agent,
        phase: rowPhase(r),
        ordinal: i + 1,
        visit: visits.get(r.runId),
        waveIndex: r.waveIndex,
        subAgents: subAgents.get(r.runId) ?? 0,
        bar: barOf(r),
      })),
    };
  });
  const firstStart = (l: TraceLane) => least(l.runs.map((r) => r.bar?.start)) ?? Infinity;
  lanes.sort((a, b) => {
    const [x, y] = [firstStart(a), firstStart(b)];
    return x === y ? 0 : x - y;
  });

  const bounds = boundsOf(view, lanes, live, clock);
  if (bounds) {
    const clamp = (ms: number) => Math.min(Math.max(ms, bounds.start), bounds.end);
    for (const { runs } of lanes) {
      for (const r of runs) if (r.bar) r.bar = { ...r.bar, start: clamp(r.bar.start), end: clamp(r.bar.end) };
    }
  }
  return { bounds, live, phase: view.walk && rowPhase(view.walk), lanes, counts };
}

function boundsOf(view: WalkView, lanes: readonly TraceLane[], live: boolean, clock: number): TraceSpan | undefined {
  const bars = lanes.flatMap((l) => l.runs.flatMap((r) => (r.bar ? [r.bar] : [])));
  const { walk } = view;
  // A walk only SEEN, whose start nobody named, began no later than its runs.
  const named = walk && at(walk.startedAt) !== undefined;
  const start = named ? startOf(walk) : least([walk && seenAt(walk), ...bars.map((b) => b.start)]);
  if (start === undefined) return undefined;
  const ended = walk && !live ? at(walk.ts) : undefined;
  const end = live ? clock : (ended ?? bars.reduce((ms, b) => Math.max(ms, b.end), start));
  return { start, end: Math.max(start, end) };
}

/** Which line of its lane each run is drawn on, so that runs going at the
 *  same time (a wave) do not cover each other. `minMs` is the least a bar
 *  takes up on screen, as time. Runs without a bar are absent. */
export function packRuns(runs: readonly TraceRun[], bounds: TraceSpan, minMs: number): Map<string, number> {
  const freeFrom: number[] = [];
  const out = new Map<string, number>();
  const bars = runs.flatMap((r) => (r.bar ? [{ id: r.runId, ...r.bar }] : []));
  for (const b of bars.sort((x, y) => x.start - y.start)) {
    // A short bar at the right edge is drawn to its left, inside the axis.
    const from = Math.min(b.start, bounds.end - minMs);
    let line = freeFrom.findIndex((free) => free <= from);
    if (line < 0) line = freeFrom.length;
    freeFrom[line] = Math.max(b.end, from + minMs);
    out.set(b.id, line);
  }
  return out;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const STEPS = [
  100, 200, 500,
  ...[1, 2, 5, 10, 15, 30].map((n) => n * SECOND),
  ...[1, 2, 5, 10, 15, 30].map((n) => n * MINUTE),
  ...[1, 2, 3, 6, 12, 24].map((n) => n * HOUR),
];

/** Round offsets from the walk's start to label the axis with: at most
 *  `max` + 1 of them, the first always 0. */
export function traceTicks(spanMs: number, max = 5): number[] {
  const day = 24 * HOUR;
  const step = STEPS.find((s) => spanMs / s <= max) ?? Math.ceil(spanMs / max / day) * day;
  const out: number[] = [];
  for (let ms = 0; ms <= spanMs; ms += step) out.push(ms);
  return out;
}

/** A duration in at most two units: 850 ms, 12 s, 1 m 12 s, 1 h 03 m. Cut, not
 *  rounded, so a run is never said to have worked longer than it did. */
export function formatDuration(ms: number, t: WorkflowMessages = en): string {
  const d = t.trace.duration;
  const whole = Number.isFinite(ms) ? Math.max(0, Math.floor(ms)) : 0;
  if (whole < SECOND) return d.millis(whole);
  if (whole < MINUTE) return d.seconds(Math.floor(whole / SECOND));
  const two = (n: number) => String(n).padStart(2, "0");
  if (whole < HOUR) {
    const s = Math.floor((whole % MINUTE) / SECOND);
    const m = Math.floor(whole / MINUTE);
    return s ? d.minutesSeconds(m, two(s)) : d.minutes(m);
  }
  const m = Math.floor((whole % HOUR) / MINUTE);
  const h = Math.floor(whole / HOUR);
  return m ? d.hoursMinutes(h, two(m)) : d.hours(h);
}
