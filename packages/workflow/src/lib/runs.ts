import { en, type WorkflowMessages } from "../i18n/en";
// The Run as the canvas's data source (RFC CZ C13, M3).
//
// A walk is a run, and every run it starts carries `parent_context.walk_id`
// (= the walk's run id), the `state` that started it and that state's `visit`
// (loomcycle 1.101, gap G3). One listing (listWalkRuns) and one filtered
// stream (streamUserRunStates({ walkId })) therefore describe the whole walk.
// The host maps both onto WalkRunRow and hands them here; this module folds
// them into what the canvas draws.
//
// NOT a cache of run content: rows carry status and identity only. A run's
// prompt and result are read from the run when asked for (getRun /
// getRunPrompt), so a reload, a second tab and a second operator see the same
// thing (C6, "wave data comes from the run join").
//
// Pure: no React, no SDK.

/** One run, as the canvas needs it. The host maps an SDK `Agent` (listing) or
 *  `RunStateEvent` (stream) onto this — the package depends on no SDK. */
export interface WalkRunRow {
  runId: string;
  agentId: string;
  agent: string;
  /** running | completed | failed | cancelled | rejected | configured | … */
  status: string;
  /** RFC3339 of this state; the newer row wins. */
  ts: string;
  /** When the run started, where the source says. */
  startedAt?: string;
  /** Set by foldWalk, never by a host: the earliest instant any row of this
   *  run carried, once there has been more than one. The stream names no start,
   *  so until a listing does, this is the best there is. */
  firstSeenAt?: string;
  /** Members only: the state that started this run, and the WALK's ordinal of
   *  that state visit (1 = the first state the walk ran) — not a per-state
   *  count; visitNumbers turns it into one. */
  state?: string;
  stateVisit?: number;
  /** The run that started this one. A member's is the walk; a background
   *  sub-agent's is the member (or sub-agent) that spawned it. */
  parentRunId?: string;
  /** Starter members only. */
  waveId?: string;
  waveIndex?: number;
  /** What a running run is blocked on (loomcycle 1.101, gap G1). `children`:
   *  it ended its turn and waits for its background sub-agents (1.105). */
  awaited?: "channel" | "interrupted" | "review" | "input" | "children";
  /** The channel, interruption kind, the agent_stop hook holding a review, or
   *  the child run ids, comma-separated. */
  awaitedOn?: string;
  /** When an unruled review hold ends as rejected. */
  holdExpiresAt?: string;
  error?: string;
  stopReason?: string;
}

export interface WalkView {
  walkRunId: string;
  /** The walk's own run, once seen. */
  walk?: WalkRunRow;
  /** Every member run, by run id. */
  members: ReadonlyMap<string, WalkRunRow>;
  /** The runs members started themselves — sub-agents, at any depth — by run
   *  id. Kept apart from `members`: a state's counts, its place in the walk's
   *  progress and its live lines are its members' alone. */
  children?: ReadonlyMap<string, WalkRunRow>;
}

export function emptyWalk(walkRunId: string): WalkView {
  return { walkRunId, members: new Map() };
}

/** Terminal statuses. A held run is still `running` with awaited=review. */
const TERMINAL = new Set(["completed", "failed", "cancelled", "rejected"]);

export function isTerminal(status: string): boolean {
  return TERMINAL.has(status);
}

// A row's instant as epoch milliseconds, for comparing rows from the two
// sources. They are compared as TIMES, never as strings: the listing writes
// the server's local offset with microseconds ("…12:37:14.827396+03:00"), the
// stream UTC whole seconds ("…09:37:48Z"), so as strings a listing row on any
// server east of UTC looks newer and rolls every streamed transition back.
//
// The fraction is cut (or padded) to exactly three digits first, so the input
// is the ECMAScript date-time format every engine must parse — Go trims
// trailing zeros, and accepting longer fractions is an engine extension the
// Tauri webview need not share. Microseconds beyond the millisecond are
// therefore ignored: two rows in the same millisecond tie. An unparseable
// instant sorts as the oldest.
export function instantMs(ts: string): number {
  const millis = ts.replace(
    /(T\d{2}:\d{2}:\d{2})\.(\d+)/,
    (_, hms: string, frac: string) => `${hms}.${frac.padEnd(3, "0").slice(0, 3)}`,
  );
  const ms = Date.parse(millis);
  return Number.isNaN(ms) ? -Infinity : ms;
}

/** Fold rows into the view. A row replaces the one it has only when it is
 *  NOT older: the stream can deliver a transition before the hydration page
 *  that predates it, and the page must not roll the run back. Equal
 *  instants take the newcomer, whatever their spelling (as do two unparseable
 *  ones) — and a terminal row is never replaced by a non-terminal one,
 *  because a run does not come back from completed.
 *
 *  A row that is not taken still teaches WHEN the run started: a listing that
 *  lands after a newer stream frame is the only one of the two to say so. */
export function foldWalk(view: WalkView, rows: readonly WalkRunRow[]): WalkView {
  let walk = view.walk;
  let members: Map<string, WalkRunRow> | undefined;
  let children: Map<string, WalkRunRow> | undefined;
  const newer = (prev: WalkRunRow, next: WalkRunRow) => {
    if (isTerminal(prev.status) && !isTerminal(next.status)) return false;
    return instantMs(next.ts) >= instantMs(prev.ts);
  };
  // `prev` itself when the row changes nothing, so the view can stay the same.
  const merge = (prev: WalkRunRow | undefined, next: WalkRunRow) =>
    !prev ? next : newer(prev, next) ? withIdentity(next, prev) : withEarlierTimes(prev, next);
  for (const r of rows) {
    if (r.runId === view.walkRunId) {
      walk = merge(walk, r);
      continue;
    }
    // A run some OTHER run started is a sub-agent, not a member — by its own
    // row, so the order rows arrive in does not matter. A frame that omits the
    // parent is of whatever the run is already known to be.
    const known = (children ?? view.children)?.get(r.runId);
    if (known || (r.parentRunId && r.parentRunId !== view.walkRunId)) {
      const merged = merge(known, r);
      if (merged === known) continue;
      children ??= new Map(view.children);
      children.set(r.runId, merged);
      continue;
    }
    const cur = (members ?? view.members).get(r.runId);
    const merged = merge(cur, r);
    if (merged === cur) continue;
    members ??= new Map(view.members);
    members.set(r.runId, merged);
  }
  if (walk === view.walk && !members && !children) return view;
  return { ...view, walk, members: members ?? view.members, ...(children || view.children ? { children: children ?? view.children } : {}) };
}

/** The earlier of two instants, by TIME; one that cannot be read never wins. */
function earlier(a: string | undefined, b: string | undefined): string | undefined {
  if (!a || !b) return a || b;
  const [x, y] = [instantMs(a), instantMs(b)];
  if (y === -Infinity) return a;
  return x === -Infinity || y < x ? b : a;
}

const firstSeen = (r: WalkRunRow) => r.firstSeenAt ?? r.ts;

/** `kept`, with an earlier start or first sight learnt from a row that is
 *  otherwise too old to take — `kept` itself when it teaches nothing. */
function withEarlierTimes(kept: WalkRunRow, old: WalkRunRow): WalkRunRow {
  const startedAt = earlier(kept.startedAt, old.startedAt);
  const firstSeenAt = earlier(firstSeen(kept), firstSeen(old));
  return startedAt === kept.startedAt && firstSeenAt === firstSeen(kept) ? kept : { ...kept, startedAt, firstSeenAt };
}

/** The newer row is authoritative for everything that CHANGES — status, and
 *  above all `awaited`: a hold that has cleared is reported by the field's
 *  ABSENCE, so merging "defined fields only" would keep a stale hold forever.
 *  Only the run's place in the graph, which never changes, is carried over
 *  when a frame omits it — and a review hold's deadline while the run is
 *  STILL held: only the stream carries holdExpiresAt, so a heartbeat listing
 *  landing mid-hold would otherwise drop it. Once the hold clears, so does
 *  the deadline. */
function withIdentity(next: WalkRunRow, prev: WalkRunRow): WalkRunRow {
  return {
    ...next,
    parentRunId: next.parentRunId ?? prev.parentRunId,
    startedAt: earlier(prev.startedAt, next.startedAt),
    firstSeenAt: earlier(firstSeen(prev), firstSeen(next)),
    state: next.state ?? prev.state,
    stateVisit: next.stateVisit ?? prev.stateVisit,
    waveId: next.waveId ?? prev.waveId,
    waveIndex: next.waveIndex ?? prev.waveIndex,
    holdExpiresAt:
      next.holdExpiresAt ??
      (next.awaited === "review" && prev.awaited === "review" ? prev.holdExpiresAt : undefined),
  };
}

/** A row's lifecycle, as the canvas words it. */
export type RowPhase = "running" | "held" | "waiting" | "completed" | "failed" | "cancelled" | "rejected";

export function rowPhase(r: WalkRunRow): RowPhase {
  if (r.status === "completed" || r.status === "failed" || r.status === "cancelled" || r.status === "rejected") {
    return r.status;
  }
  if (r.awaited === "review") return "held";
  if (r.awaited) return "waiting";
  return "running";
}

/** What a waiting run is waiting on, in words — undefined when the row is not
 *  waiting, or says nothing about why. `awaitedOn` is the runtime's own text
 *  for it: a channel name, an interruption kind, or the child run ids,
 *  comma-separated (loomcycle 1.105, a run that ended its turn with
 *  background sub-agents still running). */
export function waitingNote(r: WalkRunRow, t: WorkflowMessages = en): string | undefined {
  const w = t.runs.waiting;
  if (rowPhase(r) !== "waiting") return undefined;
  const on = (r.awaitedOn ?? "").trim();
  switch (r.awaited) {
    case "children": {
      const ids = on.split(",").map((id) => id.trim()).filter(Boolean);
      if (!ids.length) return w.subAgents;
      return w.someSubAgents(ids.length, ids.slice(0, 3).join(", "), Math.max(0, ids.length - 3));
    }
    case "channel":
      return on ? w.channelOf(on) : w.channel;
    case "interrupted":
      return on ? w.answerTo(on) : w.answer;
    case "input":
      return w.operator;
    default:
      return undefined;
  }
}

export interface StatePulse {
  total: number;
  running: number;
  held: number;
  waiting: number;
  completed: number;
  failed: number;
  rejected: number;
  cancelled: number;
}

const ZERO: StatePulse = {
  total: 0,
  running: 0,
  held: 0,
  waiting: 0,
  completed: 0,
  failed: 0,
  rejected: 0,
  cancelled: 0,
};

/** Every state's run counts, keyed by state id. */
export function statePulses(view: WalkView): Map<string, StatePulse> {
  const out = new Map<string, StatePulse>();
  for (const r of view.members.values()) {
    if (!r.state) continue;
    const p = { ...(out.get(r.state) ?? ZERO) };
    p.total++;
    p[rowPhase(r)]++;
    out.set(r.state, p);
  }
  return out;
}

/** The one-line face for a state, e.g. "3/8 done · 1 held · 4 running".
 *  Empty when the state has started nothing yet. */
export function pulseLabel(p?: StatePulse, t: WorkflowMessages = en): string {
  if (!p || !p.total) return "";
  const n = t.node.pulse;
  const parts = [n.done(p.completed, p.total)];
  if (p.held) parts.push(n.held(p.held));
  if (p.waiting) parts.push(n.waiting(p.waiting));
  if (p.running) parts.push(n.running(p.running));
  if (p.failed) parts.push(n.failed(p.failed));
  if (p.rejected) parts.push(n.rejected(p.rejected));
  if (p.cancelled) parts.push(n.cancelled(p.cancelled));
  return parts.join(" · ");
}

/** A state's runs in the order they happened: visit, then wave position. */
export function rowsForState(view: WalkView, state: string): WalkRunRow[] {
  return [...view.members.values()]
    .filter((r) => r.state === state)
    .sort(
      (a, b) =>
        (a.stateVisit ?? 0) - (b.stateVisit ?? 0) ||
        (a.waveIndex ?? 0) - (b.waveIndex ?? 0) ||
        instantMs(a.ts) - instantMs(b.ts),
    );
}

/** The one member of `state` a person can stop or write to from the node's
 *  card: live, and not waiting on a verdict. A state with several such runs at
 *  once (a fan-out) has none here; each is reached from its row in the panel,
 *  where it can be told from the others. */
export function steerableRow(view: WalkView, state: string): WalkRunRow | undefined {
  const live = rowsForState(view, state).filter((r) => !isTerminal(r.status) && rowPhase(r) !== "held");
  return live.length === 1 ? live[0] : undefined;
}

/** The runs `runId` started itself, oldest first. */
export function childRows(view: WalkView, runId: string): WalkRunRow[] {
  return [...(view.children?.values() ?? [])]
    .filter((r) => r.parentRunId === runId)
    .sort((a, b) => instantMs(a.startedAt ?? a.ts) - instantMs(b.startedAt ?? b.ts) || (a.runId < b.runId ? -1 : 1));
}

/** `rows`, each followed by everything it started, depth first — a state's
 *  runs with their sub-agents, for a picker. */
export function withDescendants(view: WalkView, rows: readonly WalkRunRow[]): WalkRunRow[] {
  const out: WalkRunRow[] = [];
  const seen = new Set<string>();
  const visit = (r: WalkRunRow) => {
    if (seen.has(r.runId)) return;
    seen.add(r.runId);
    out.push(r);
    childRows(view, r.runId).forEach(visit);
  };
  rows.forEach(visit);
  return out;
}

/** Each state's most recent run that is still going — the one Run mode
 *  follows live on its node. */
export function liveRunByState(view: WalkView): Map<string, WalkRunRow> {
  const out = new Map<string, WalkRunRow>();
  for (const r of view.members.values()) {
    if (!r.state || isTerminal(r.status)) continue;
    const cur = out.get(r.state);
    if (!cur || instantMs(r.ts) >= instantMs(cur.ts)) out.set(r.state, r);
  }
  return out;
}

/** The state the walk ran LAST — its most recent member, by instant (never
 *  by spelling: the listing and the stream write different offsets, see
 *  instantMs). Undefined before any member ran. */
export function lastState(view: WalkView): string | undefined {
  let last: WalkRunRow | undefined;
  for (const r of view.members.values()) {
    if (r.state && (!last || instantMs(r.ts) >= instantMs(last.ts))) last = r;
  }
  return last?.state;
}

/** Each row's visit number WITHIN its state: the rank of its walk ordinal
 *  among the distinct ordinals in `rows` (one state's rows). The runtime's
 *  state_visit counts the walk's visits across all states, so a state the walk
 *  reaches second carries 2 on its first visit. Rows without one are absent. */
export function visitNumbers(rows: readonly WalkRunRow[]): Map<string, number> {
  const ordinals = [...new Set(rows.flatMap((r) => (r.stateVisit ? [r.stateVisit] : [])))].sort((a, b) => a - b);
  const out = new Map<string, number>();
  for (const r of rows) if (r.stateVisit) out.set(r.runId, ordinals.indexOf(r.stateVisit) + 1);
  return out;
}

/** What the walk's OWN run says about the session (C5 machine events):
 *  - `ended` once the walk run is terminal;
 *  - `parked` while it waits on an Interruption — the before_dispatch pause
 *    is the walk asking an operator (CY Decision 4 amended);
 *  - `released` when that wait clears;
 *  - nothing otherwise. */
export type WalkSignal =
  | { t: "ended"; status: "completed" | "failed" | "aborted"; detail?: string }
  | { t: "parked" }
  | { t: "released" }
  | null;

export function walkSignal(prev: WalkRunRow | undefined, next: WalkRunRow | undefined): WalkSignal {
  if (!next || prev === next) return null;
  if (isTerminal(next.status)) {
    const status = next.status === "completed" ? "completed" : next.status === "cancelled" ? "aborted" : "failed";
    return { t: "ended", status, detail: next.error ?? next.stopReason ?? undefined };
  }
  const was = prev?.awaited === "interrupted";
  const is = next.awaited === "interrupted";
  if (is && !was) return { t: "parked" };
  if (was && !is) return { t: "released" };
  return null;
}
