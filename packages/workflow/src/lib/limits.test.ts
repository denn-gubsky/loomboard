import { describe, expect, it } from "vitest";
import { fromDefinition, toDefinition } from "./model";
import {
  edgeLimit,
  exhaustTargets,
  limitPatch,
  patchEdge,
  patchState,
  renameInRoutes,
  runLimitFault,
  runLimitRows,
  runLimits,
  stateLimit,
} from "./limits";

const def = {
  entry: "intake",
  states: [
    { state: "intake", handler: { kind: "starter", source: { kind: "input" }, fanout: { agent: "dev", per: "message", max: 1 } } },
    { state: "develop", handler: { kind: "agent", agent: "dev" }, max_iterations: 6, on_exhausted: "ask" },
    { state: "review", handler: { kind: "agent", agent: "reviewer" } },
    { state: "ask", handler: { kind: "agent", agent: "lead" } },
    { state: "done", handler: { kind: "terminal" } },
  ],
  transitions: [
    { from: "intake", to: "develop", on: "success" },
    { from: "develop", to: "review", on: "success" },
    { from: "review", to: "develop", on: "pushback:rework", max_takes: 3, on_exhausted: "ask" },
    { from: "review", to: "done", on: "success" },
    { from: "ask", to: "done", on: "success" },
  ],
};
const model = () => fromDefinition(def);
const node = (id: string) => model().nodes.find((n) => n.id === id)!;

describe("reading a limit", () => {
  it("reads a state's and a transition's own number and route", () => {
    expect(stateLimit(node("develop"))).toEqual({ max: 6, onExhausted: "ask" });
    expect(stateLimit(node("review"))).toEqual({});
    expect(edgeLimit(model().edges[2])).toEqual({ max: 3, onExhausted: "ask" });
    expect(edgeLimit(model().edges[1])).toEqual({});
  });

  it("offers every state a route may name: not the excluded one, not a starter that reads the walk's input", () => {
    expect(exhaustTargets(model(), ["develop"])).toEqual(["review", "ask", "done"]);
  });
});

describe("changing a limit", () => {
  it("writes a state's keys, and leaves an untouched definition as it was", () => {
    const m = model();
    expect(toDefinition(m)).toEqual(def);
    const next = { ...m, nodes: m.nodes.map((n) => (n.id === "review" ? patchState(n, limitPatch("max_iterations", { max: 4, onExhausted: "ask" })) : n)) };
    expect((toDefinition(next).states as unknown[])[2]).toEqual({ ...def.states[2], max_iterations: 4, on_exhausted: "ask" });
  });

  it("removes a cleared key instead of writing a zero, and drops a change made back", () => {
    const cleared = patchState(node("develop"), limitPatch("max_iterations", {}));
    expect(cleared.stateRemoved?.sort()).toEqual(["max_iterations", "on_exhausted"]);
    const m = model();
    const out = toDefinition({ ...m, nodes: m.nodes.map((n) => (n.id === "develop" ? cleared : n)) });
    expect((out.states as unknown[])[1]).toEqual({ state: "develop", handler: { kind: "agent", agent: "dev" } });
    const back = patchState(cleared, limitPatch("max_iterations", { max: 6, onExhausted: "ask" }));
    expect(back.statePatch).toBeUndefined();
    expect(back.stateRemoved).toBeUndefined();
  });

  it("keeps a state's route without a number of its own: the team's number applies", () => {
    expect(limitPatch("max_iterations", { onExhausted: "ask" })).toEqual({ max_iterations: undefined, on_exhausted: "ask" });
  });

  it("clears a transition's route with its number: the runtime refuses a route that is never used", () => {
    const e = patchEdge(model().edges[2], limitPatch("max_takes", { onExhausted: "ask" }));
    expect(e.raw).toEqual({ from: "review", to: "develop", on: "pushback:rework" });
    expect(patchEdge(model().edges[1], limitPatch("max_takes", { max: 2.9 })).raw.max_takes).toBe(2);
  });

  it("carries a rename into every route", () => {
    const m = renameInRoutes(model(), "ask", "lead");
    expect(stateLimit(m.nodes[1]).onExhausted).toBe("lead");
    expect(edgeLimit(m.edges[2]).onExhausted).toBe("lead");
  });
});

describe("other numbers for one walk", () => {
  const rows = runLimitRows(model());

  it("offers the team's number, then each state and transition with its own", () => {
    expect(rows).toEqual([
      { key: "team", kind: "team", value: 10 },
      { key: "state develop", kind: "state", state: "develop", value: 6 },
      { key: "transition review pushback:rework", kind: "transition", from: "review", on: "pushback:rework", to: "develop", value: 3 },
    ]);
  });

  it("sends only what was changed, in the wire's shape", () => {
    expect(runLimits(rows, {})).toBeUndefined();
    expect(runLimits(rows, { team: "10", "state develop": " 6 " })).toBeUndefined();
    expect(runLimits(rows, { team: "5", "state develop": "4", "transition review pushback:rework": "1" })).toEqual({
      max_iterations: 5,
      states: { develop: 4 },
      transitions: [{ from: "review", on: "pushback:rework", max_takes: 1 }],
    });
  });

  it("refuses a number the runtime would refuse, and never sends it", () => {
    expect(["0", "1001", "2.5", "x"].map(runLimitFault)).toEqual([true, true, true, true]);
    expect(["", " ", "1", "1000"].map(runLimitFault)).toEqual([false, false, false, false]);
    expect(runLimits(rows, { team: "0", "state develop": "4" })).toEqual({ states: { develop: 4 } });
  });
});
