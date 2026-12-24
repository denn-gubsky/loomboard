import { describe, expect, it } from "vitest";
import { resolveWorkflowMessages } from "../i18n";
import { emptyWalk, foldWalk, type WalkRunRow } from "./runs";
import { formatDuration, isWalkLive, packRuns, traceOf, traceTicks, type TraceRun, type WalkTrace } from "./trace";

const WALK = "r_walk";
const T0 = Date.UTC(2026, 11, 24, 10, 0, 0);
const at = (s: number) => new Date(T0 + s * 1000).toISOString();
const ms = (s: number) => T0 + s * 1000;
const row = (o: Partial<WalkRunRow> & { runId: string }): WalkRunRow => ({ agentId: `a_${o.runId}`, agent: "x", status: "running", ts: at(0), ...o });
const walk = (o: Partial<WalkRunRow> = {}) => row({ runId: WALK, startedAt: at(0), ...o });
const fold = (...rows: WalkRunRow[]) => rows.reduce((v, r) => foldWalk(v, [r]), emptyWalk(WALK));
const runOf = (t: WalkTrace, id: string) => t.lanes.flatMap((l) => l.runs).find((r) => r.runId === id)!;

describe("traceOf", () => {
  it("puts the states in the order they first started, whatever order the rows came in", () => {
    const t = traceOf(
      fold(
        walk(),
        row({ runId: "e", state: "edit", startedAt: at(20), ts: at(20) }),
        row({ runId: "r", state: "research", startedAt: at(1), ts: at(10), status: "completed" }),
        row({ runId: "e0", state: "edit", startedAt: at(12), ts: at(15), status: "completed" }),
        row({ runId: "u", state: "unread", ts: "?" }),
      ),
      ms(30),
    );
    expect(t.lanes.map((l) => l.state)).toEqual(["research", "edit", "unread"]);
  });

  it("draws an ended run to its terminal row, and a live one to now", () => {
    const v = fold(
      walk(),
      row({ runId: "a", state: "s", startedAt: at(1), ts: at(5), status: "failed" }),
      row({ runId: "b", state: "s", startedAt: at(6), ts: at(7), awaited: "review" }),
    );
    const t = traceOf(v, ms(30));
    expect(runOf(t, "a")).toMatchObject({ phase: "failed", bar: { start: ms(1), end: ms(5), live: false } });
    expect(runOf(t, "b")).toMatchObject({ phase: "held", bar: { start: ms(6), end: ms(30), live: true } });
    expect(t).toMatchObject({ live: true, phase: "running", bounds: { start: ms(0), end: ms(30) } });
  });

  it("never moves a bar's start later as rows arrive", () => {
    const rows = [
      walk(),
      row({ runId: "a", state: "s", ts: at(3) }),
      row({ runId: "a", ts: at(9), awaited: "channel" }),
      // Fractions the stream had cut off: 0.4 s later than first seen.
      row({ runId: "a", ts: at(12), startedAt: at(3.4) }),
      row({ runId: "a", ts: at(20), status: "completed" }),
    ];
    for (let n = 2; n <= rows.length; n++) expect(runOf(traceOf(fold(...rows.slice(0, n)), ms(30)), "a").bar!.start, `${n} rows`).toBe(ms(3));
  });

  it("says when a start is only the first sight of the run", () => {
    const t = traceOf(fold(walk(), row({ runId: "a", state: "s", ts: at(3) }), row({ runId: "b", state: "s", ts: at(4), startedAt: at(2) })), ms(9));
    expect(runOf(t, "a").bar!.startSeen).toBe(true);
    expect(runOf(t, "b").bar).toMatchObject({ start: ms(2), startSeen: false });
  });

  it("ends an ended walk at its own end, and keeps every bar inside", () => {
    const t = traceOf(
      fold(
        walk({ startedAt: at(2), ts: at(10), status: "completed" }),
        row({ runId: "early", state: "s", startedAt: at(1), ts: at(4), status: "completed" }),
        row({ runId: "late", state: "s", startedAt: at(9), ts: at(12), status: "completed" }),
        row({ runId: "stuck", state: "s", startedAt: at(5), ts: at(6) }),
      ),
      ms(1000),
    );
    expect(t).toMatchObject({ live: false, bounds: { start: ms(2), end: ms(10) } });
    expect(["early", "late", "stuck"].map((id) => [runOf(t, id).bar!.start, runOf(t, id).bar!.end])).toEqual([
      [ms(2), ms(4)],
      [ms(9), ms(10)],
      [ms(5), ms(10)],
    ]);
  });

  it("starts at the earliest bar when nobody named the walk's start", () => {
    const run = row({ runId: "a", state: "s", startedAt: at(1), ts: at(4), status: "completed" });
    expect(traceOf(fold(run), ms(30)).bounds).toEqual({ start: ms(1), end: ms(4) });
    expect(traceOf(fold(run, row({ runId: WALK, ts: at(5), status: "completed" })), ms(30)).bounds).toEqual({ start: ms(1), end: ms(5) });
  });

  it("is not cut short by a browser clock behind the server's", () => {
    const t = traceOf(fold(walk(), row({ runId: "a", state: "s", startedAt: at(1), ts: at(8), status: "completed" })), ms(-60));
    expect(t.bounds).toEqual({ start: ms(0), end: ms(8) });
    expect(runOf(t, "a").bar).toMatchObject({ start: ms(1), end: ms(8) });
  });

  it("keeps a run whose times cannot be read, without a bar", () => {
    const t = traceOf(fold(walk(), row({ runId: "a", state: "s", ts: "soon" }), row({ runId: "b", state: "s", startedAt: at(1), ts: "", status: "completed" })), ms(9));
    expect(t.lanes[0].runs.map((r) => [r.runId, r.bar])).toEqual([["a", undefined], ["b", undefined]]);
    expect(traceOf(fold(row({ runId: "a", state: "s", ts: "soon" })), ms(9)).bounds).toBeUndefined();
  });

  it("numbers runs, visits and wave places within the state, and counts sub-agents apart", () => {
    const m = { state: "s", stateVisit: 2, parentRunId: WALK };
    const t = traceOf(
      fold(
        walk(),
        row({ ...m, runId: "w0", waveIndex: 0 }),
        row({ ...m, runId: "w1", waveIndex: 1, status: "completed" }),
        row({ ...m, runId: "again", stateVisit: 5 }),
        row({ runId: "c1", parentRunId: "w1" }),
        row({ runId: "c2", parentRunId: "w1" }),
        row({ runId: "leaf", parentRunId: "c1" }),
      ),
      ms(9),
    );
    expect(t.lanes).toHaveLength(1);
    expect(t.lanes[0].runs.map((r) => [r.runId, r.ordinal, r.visit, r.waveIndex, r.subAgents])).toEqual([
      ["w0", 1, 1, 0, 0],
      ["w1", 2, 1, 1, 2],
      ["again", 3, 2, undefined, 0],
    ]);
    expect(t.counts).toMatchObject({ total: 3, running: 2, completed: 1 });
  });

  it("gives a run that names no state a lane of its own", () => {
    expect(traceOf(fold(walk(), row({ runId: "a" })), ms(9)).lanes.map((l) => [l.state, l.runs.length])).toEqual([["", 1]]);
  });
});

describe("isWalkLive", () => {
  it("goes by the walk's own row, and by its runs until that is seen", () => {
    expect(isWalkLive(emptyWalk(WALK))).toBe(false);
    expect(isWalkLive(fold(row({ runId: "a" })))).toBe(true);
    expect(isWalkLive(fold(row({ runId: "a" }), walk({ status: "cancelled" })))).toBe(false);
  });
});

describe("packRuns", () => {
  const run = (runId: string, start: number, end: number): TraceRun => ({
    runId, agent: "x", phase: "completed", ordinal: 1, subAgents: 0, bar: { start, end, live: false, startSeen: false },
  });
  const lines = (runs: TraceRun[], minMs = 1) => Object.fromEntries(packRuns(runs, { start: 0, end: 100 }, minMs));

  it("gives runs going at once a line each, and reuses a line that is free", () => {
    expect(lines([run("a", 0, 50), run("b", 10, 20), run("c", 20, 60), run("d", 50, 90)])).toEqual({ a: 0, b: 1, c: 1, d: 0 });
  });

  it("counts the least width a bar is drawn with, at the right edge too", () => {
    expect(lines([run("a", 10, 10), run("b", 12, 12)], 5)).toEqual({ a: 0, b: 1 });
    expect(lines([run("a", 90, 97), run("b", 99, 100)], 5)).toEqual({ a: 0, b: 1 });
  });
});

describe("traceTicks", () => {
  it("labels round offsets, a few of them, for any length", () => {
    expect(traceTicks(0)).toEqual([0]);
    expect(traceTicks(72_000)).toEqual([0, 15_000, 30_000, 45_000, 60_000]);
    for (const span of [1, 850, 61_000, 3_600_000, 9 * 86_400_000]) expect(traceTicks(span).length, String(span)).toBeLessThanOrEqual(6);
  });
});

describe("formatDuration", () => {
  const cases = [850, 12_999, 60_000, 72_000, 65_000, 3_600_000, 3_780_000];
  it("uses at most two units, cut down", () => {
    expect(cases.map((n) => formatDuration(n))).toEqual(["850 ms", "12 s", "1 m", "1 m 12 s", "1 m 05 s", "1 h", "1 h 03 m"]);
    expect([-5, NaN].map((n) => formatDuration(n))).toEqual(["0 ms", "0 ms"]);
  });
  it("speaks Russian", () => {
    const ru = resolveWorkflowMessages("ru");
    expect(cases.map((n) => formatDuration(n, ru))).toEqual(["850 мс", "12 с", "1 мин", "1 мин 12 с", "1 мин 05 с", "1 ч", "1 ч 03 мин"]);
  });
});
