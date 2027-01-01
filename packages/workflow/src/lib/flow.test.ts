import { describe, expect, it } from "vitest";
import { getBezierPath, Position } from "@xyflow/react";
import {
  AGENT_HANDLE,
  HANDLE,
  markTaken,
  edgeClass,
  edgeId,
  fanoutSummary,
  followsData,
  hookLabels,
  isBackward,
  mergeMeasured,
  minimapClass,
  toBindingEdges,
  toDataEdges,
  toFlowEdges,
  clearLabels,
  pointOnCurve,
  sideLoopLabel,
  toLimitEdges,
  markTakes,
  routeText,
  ROUTE_CHARS,
  toVariableEdges,
  toVariableFrameNode,
  toFlowNodes,
  visibleEdges,
  type Measured,
} from "./flow";
import { autoLayout, withLayout } from "./layout";
import { rearrange } from "./layouts";
import { fromDefinition } from "./model";
import { bindingNodes } from "./bindings";
import { channelNodes } from "./channelNodes";
import { agentNodes } from "./agentNodes";
import { validateModel } from "./validate";
import { variableNodes } from "./variables";

const model = fromDefinition({
  entry: "code",
  states: [
    { state: "code", handler: { kind: "agent", agent: "coder", consolidator: "judge" } },
    {
      state: "review",
      handler: { kind: "parallel", agents: ["sec", "qa"], wait: "at_least:2", consolidator: "judge" },
    },
    { state: "ship", handler: { kind: "from-a-newer-runtime", source: { channel: "x" } } },
    { state: "done", handler: { kind: "terminal" } },
  ],
  transitions: [
    { from: "code", to: "review", on: "success" },
    { from: "review", to: "done", on: "success" },
    { from: "review", to: "code", on: "pushback:redo" },
    { from: "code", to: "ship", on: "conditional:ready" },
  ],
});

describe("edgeClass", () => {
  it("maps each label family to its own modifier", () => {
    expect(edgeClass("success")).toContain("--success");
    expect(edgeClass("pushback:redo")).toContain("--pushback");
    expect(edgeClass("conditional:x > 1")).toContain("--conditional");
  });

  it("gives every pushback reason the same class", () => {
    // One class per reason would be unbounded; the reason lives in the label.
    expect(edgeClass("pushback:redo")).toBe(edgeClass("pushback:rework"));
  });
});

describe("edgeId", () => {
  it("is stable across reordering and unique per outbound label", () => {
    const [a, , c] = model.edges;
    expect(edgeId(a)).toBe("code success review");
    expect(edgeId(c)).toBe("review pushback:redo code");
    expect(new Set(model.edges.map(edgeId)).size).toBe(model.edges.length);
  });
});

describe("toFlowNodes", () => {
  const findings = validateModel(model);
  const nodes = toFlowNodes(model, findings, "review");

  it("flags the entry state", () => {
    expect(nodes.find((n) => n.id === "code")!.data.isEntry).toBe(true);
    expect(nodes.find((n) => n.id === "review")!.data.isEntry).toBe(false);
  });

  it("carries the agents each state runs", () => {
    expect(nodes.find((n) => n.id === "code")!.data.agents).toEqual(["coder"]);
    expect(nodes.find((n) => n.id === "review")!.data.agents).toEqual(["sec", "qa"]);
    expect(nodes.find((n) => n.id === "done")!.data.agents).toEqual([]);
  });

  it("carries the parallel wait policy and consolidator", () => {
    const review = nodes.find((n) => n.id === "review")!.data;
    expect(review.wait).toBe("at_least:2");
    expect(review.consolidator).toBe("judge");
  });

  it("marks the selected node", () => {
    expect(nodes.find((n) => n.id === "review")!.selected).toBe(true);
    expect(nodes.find((n) => n.id === "code")!.selected).toBe(false);
  });

  it("routes each finding to its own node, errors before info", () => {
    // `ship` is an unknown kind → exactly one info finding, no errors.
    const ship = nodes.find((n) => n.id === "ship")!.data.findings;
    expect(ship).toHaveLength(1);
    expect(ship[0].level).toBe("info");
    expect(nodes.find((n) => n.id === "code")!.data.findings).toEqual([]);
  });
});

describe("toFlowEdges", () => {
  const edges = toFlowEdges(model, validateModel(model));

  it("writes only the route on a short forward hop, and nothing for plain success", () => {
    // The two states are at its ends, and their names do not fit between them.
    expect(edges.find((e) => e.id === "code success review")!.label).toBe("");
    expect(edges.find((e) => e.id === "code conditional:ready ship")!.label).toBe("ready");
  });

  it("cuts a route to what fits between two nodes", () => {
    expect(routeText("conditional:out.verdict == 'drop'")).toBe("out.verdict == 'drop'".slice(0, 19) + "…");
    expect(routeText("pushback:redo")).toBe("redo");
    // A route with nothing after its kind is written as it is.
    expect(routeText("pushback")).toBe("pushback");
    expect(routeText("conditional:")).toBe("conditional:");
    expect(Array.from(routeText("conditional:" + "😀".repeat(30)))).toHaveLength(ROUTE_CHARS);
  });

  it("writes the whole step on an edge that arcs back under the row", () => {
    expect(edges.find((e) => e.id === "review pushback:redo code")!.label).toBe("review → code · pushback:redo");
  });

  it("names the whole step for a reader who cannot see the edge", () => {
    expect(edges.find((e) => e.id === "code success review")!.ariaLabel).toBe("code → review");
    expect(edges.find((e) => e.id === "code conditional:ready ship")!.ariaLabel).toBe("code → ship · conditional:ready");
  });

  it("drops only the transitions when they are switched off", () => {
    const all = [...edges, ...toDataEdges(channelNodes(model))];
    expect(visibleEdges(all, true)).toHaveLength(all.length);
    const off = visibleEdges(all, false);
    expect(off.every((e) => e.data.kind !== "control")).toBe(true);
    expect(off).toHaveLength(all.length - edges.length);
  });

  it("tags every edge as control flow", () => {
    // Data edges (RFC CZ C1) arrive with the Starter; the discriminator is
    // already carried so that addition does not reshape this contract.
    expect(edges.every((e) => e.data.kind === "control")).toBe(true);
  });

  it("preserves source and target", () => {
    const e = edges.find((x) => x.id === "review pushback:redo code")!;
    expect([e.source, e.target]).toEqual(["review", "code"]);
  });
});

// The pushback loop is THE characteristic shape of a team graph, and it is
// what shipped broken: with only a right source and a left target handle, a
// backward edge left the source's right side and re-entered the target's
// left, curving back through the nodes and stacking on top of the forward
// edge between the same pair so only one label was legible.
describe("backward edge routing", () => {
  // draft ⇄ edit is reciprocal — draft → edit forward, edit → draft pushback,
  // which is the marketing template's real shape.
  const reciprocal = fromDefinition({
    entry: "draft",
    states: [
      { state: "draft", handler: { kind: "agent", agent: "w" } },
      { state: "edit", handler: { kind: "agent", agent: "e" } },
      { state: "published", handler: { kind: "terminal" } },
    ],
    transitions: [
      { from: "draft", to: "edit", on: "success" },
      { from: "edit", to: "published", on: "success" },
      { from: "edit", to: "draft", on: "pushback:revise" },
    ],
    layout: {
      nodes: { draft: { x: 0, y: 0 }, edit: { x: 280, y: 0 }, published: { x: 560, y: 0 } },
    },
  });

  it("reads direction from the laid-out positions", () => {
    expect(isBackward(reciprocal, "draft", "edit")).toBe(false);
    expect(isBackward(reciprocal, "edit", "draft")).toBe(true);
  });

  it("treats a self-transition as a loop", () => {
    expect(isBackward(reciprocal, "edit", "edit")).toBe(true);
  });

  it("routes a forward edge across the row and a backward one under it", () => {
    const edges = toFlowEdges(reciprocal, []);
    const fwd = edges.find((e) => e.id === "draft success edit")!;
    const back = edges.find((e) => e.id === "edit pushback:revise draft")!;

    expect([fwd.sourceHandle, fwd.targetHandle]).toEqual([HANDLE.sourceRight, HANDLE.targetLeft]);
    expect([back.sourceHandle, back.targetHandle]).toEqual([
      HANDLE.sourceBottom,
      HANDLE.targetBottom,
    ]);
  });

  it("gives a reciprocal pair different handles so neither hides the other", () => {
    const edges = toFlowEdges(reciprocal, []);
    const fwd = edges.find((e) => e.id === "draft success edit")!;
    const back = edges.find((e) => e.id === "edit pushback:revise draft")!;
    // Same node pair, so the ONLY thing separating the two paths is the
    // handle PAIR. Comparing the handles individually would pass even when
    // both edges route right→left, which is the bug — assert the pairs differ.
    expect([back.sourceHandle, back.targetHandle]).not.toEqual([
      fwd.sourceHandle,
      fwd.targetHandle,
    ]);
  });

  it("uses smoothstep for a backward edge and the default curve forward", () => {
    const edges = toFlowEdges(reciprocal, []);
    expect(edges.find((e) => e.id === "edit pushback:revise draft")!.type).toBe("smoothstep");
    expect(edges.find((e) => e.id === "draft success edit")!.type).toBeUndefined();
  });

  it("does not call a same-column edge backward", () => {
    const stacked = fromDefinition({
      entry: "a",
      states: [
        { state: "a", handler: { kind: "agent", agent: "x" } },
        { state: "b", handler: { kind: "terminal" } },
      ],
      transitions: [{ from: "a", to: "b", on: "success" }],
      layout: { nodes: { a: { x: 100, y: 0 }, b: { x: 100, y: 150 } } },
    });
    expect(isBackward(stacked, "a", "b")).toBe(false);
  });
});

describe("sides of a transition between ordinary states", () => {
  /** One transition a → b, "b" at (x, y) from "a", beside `others`. */
  const route = (
    [x, y]: [number, number],
    { on = "success", others = {}, measured }: { on?: string; others?: Record<string, { x: number; y: number }>; measured?: Measured } = {},
  ) => {
    const m = fromDefinition({
      entry: "a",
      states: ["a", "b", ...Object.keys(others)].map((state) => ({ state, handler: { kind: "agent", agent: "x" } })),
      transitions: [{ from: "a", to: "b", on }],
      layout: { nodes: { a: { x: 0, y: 0 }, b: { x, y }, ...others } },
    });
    const [e] = toFlowEdges(m, [], measured);
    return [e.sourceHandle, e.targetHandle, e.type];
  };
  const LOOP = [HANDLE.sourceBottom, HANDLE.targetBottom, "smoothstep"];

  it("crosses a row from left to right, whatever the route", () => {
    expect(route([340, 0])).toEqual(["s-right", "t-left", undefined]);
    expect(route([340, 50], { on: "pushback:redo" })).toEqual(["s-right", "t-left", undefined]);
  });

  it("steps from right to left between neighbours, as in a snake's second row", () => {
    expect(route([-340, 0])).toEqual(["s-left", "t-right", undefined]);
    // Something between them in another row is not in the way.
    expect(route([-680, 0], { others: { c: { x: -340, y: 260 } } })).toEqual(["s-left", "t-right", undefined]);
  });

  it("loops under the row for a return, and where a node stands between", () => {
    expect(route([-340, 0], { on: "pushback:redo" })).toEqual(LOOP);
    expect(route([-680, 0], { others: { c: { x: -340, y: 0 } } })).toEqual(LOOP);
  });

  it("loops for a transition onto its own state", () => {
    const m = fromDefinition({
      entry: "a",
      states: [{ state: "a", handler: { kind: "agent", agent: "x" } }],
      transitions: [{ from: "a", to: "a", on: "conditional:more" }],
    });
    const [e] = toFlowEdges(m, []);
    expect([e.sourceHandle, e.targetHandle, e.type]).toEqual(LOOP);
  });

  it("joins the facing sides of two rows, returns included", () => {
    expect(route([0, 260])).toEqual(["s-bottom", "t-top", undefined]);
    expect(route([0, -260])).toEqual(["s-top", "t-bottom", undefined]);
    expect(route([-200, -460], { on: "pushback:redo" })).toEqual(["s-top", "t-bottom", undefined]);
    expect(route([400, 260])).toEqual(["s-right", "t-left", undefined]);
    expect(route([-400, 260], { on: "pushback:redo" })).toEqual(["s-left", "t-right", undefined]);
  });

  it("goes by measured sizes", () => {
    expect(route([150, 140])).toEqual(["s-right", "t-left", undefined]);
    // A wide "a": its centre is almost above b's.
    expect(route([150, 140], { measured: { a: { width: 400, height: 90 } } })).toEqual(["s-bottom", "t-top", undefined]);
  });

  it("keeps a return a loop while a walk makes one node of the row taller", () => {
    expect(route([-340, 0], { on: "pushback:redo", measured: { a: { width: 220, height: 300 } } })).toEqual(LOOP);
  });

  it("gives two neighbours that lead to each other different handles on every side", () => {
    for (const b of [{ x: 340, y: 0 }, { x: 0, y: 260 }]) {
      const m = fromDefinition({
        entry: "a",
        states: ["a", "b"].map((state) => ({ state, handler: { kind: "agent", agent: "x" } })),
        transitions: [{ from: "a", to: "b", on: "success" }, { from: "b", to: "a", on: "conditional:again" }],
        layout: { nodes: { a: { x: 0, y: 0 }, b } },
      });
      const ends = toFlowEdges(m, []).flatMap((e) => [`${e.source} ${e.sourceHandle}`, `${e.target} ${e.targetHandle}`]);
      expect(new Set(ends).size).toBe(4);
    }
  });

  /** Plain states at the given places, and the loops' handles and offsets. */
  const loops = (nodes: Record<string, { x: number; y: number }>, edges: [string, string, string][], measured?: Measured) =>
    toFlowEdges(
      fromDefinition({
        entry: "a",
        states: Object.keys(nodes).map((state) => ({ state, handler: { kind: "agent", agent: "x" } })),
        transitions: edges.map(([from, to, on]) => ({ from, to, on })),
        layout: { nodes },
      }),
      [],
      measured,
    ).map((e) => [e.sourceHandle, e.targetHandle, e.type, e.pathOptions?.offset]);
  const column = { a: { x: 0, y: 0 }, b: { x: 0, y: 190 }, c: { x: 0, y: 380 }, d: { x: 0, y: 570 } };
  const row = { a: { x: 0, y: 0 }, b: { x: 340, y: 0 }, c: { x: 680, y: 0 }, d: { x: 1020, y: 0 } };
  const beside = (offset: number) => ["s-right", "t-right", "sideLoop", offset];
  const under = (offset?: number) => ["s-bottom", "t-bottom", "smoothstep", offset];

  it("takes a return in a column down its side, and steps straight to the next", () => {
    expect(loops(column, [["a", "b", "success"], ["b", "a", "pushback:redo"]])).toEqual([
      beside(30),
      ["s-bottom", "t-top", undefined, undefined],
    ]);
  });

  it("goes round a state between two others in a column, whatever the route", () => {
    expect(loops(column, [["a", "c", "conditional:skip"]])).toEqual([beside(30)]);
    // A wider one between them is passed too.
    expect(loops(column, [["c", "a", "pushback:x"]], { b: { width: 300, height: 90 } })).toEqual([beside(110)]);
  });

  it("sets returns that would share a line apart, the longer further out", () => {
    const returns: [string, string, string][] = [["d", "a", "pushback:x"], ["c", "b", "pushback:y"]];
    expect(loops(column, returns)).toEqual([beside(60), beside(30)]);
    expect(loops(row, returns)).toEqual([under(40), under()]);
  });

  it("draws a loop further out first, so an inner one's label lies over its line", () => {
    expect(loops(column, [["c", "b", "pushback:y"], ["d", "a", "pushback:x"]])).toEqual([beside(60), beside(30)]);
  });

  it("gives every return down a column a label of its own line", () => {
    const m = fromDefinition({
      entry: "a",
      states: Object.keys(column).map((state) => ({ state, handler: { kind: "agent", agent: "x" } })),
      transitions: [
        { from: "d", to: "c", on: "pushback:near" },
        { from: "d", to: "a", on: "pushback:far" },
        { from: "b", to: "a", on: "pushback:other" },
        { from: "b", to: "d", on: "conditional:down" },
      ],
      layout: { nodes: column },
    });
    const at = new Map(
      toFlowEdges(m, []).map((e) => {
        const y = (id: string) => column[id as keyof typeof column].y + 45;
        return [
          e.data.on,
          sideLoopLabel({ sourceX: 220, targetX: 220, sourceY: y(e.source), targetY: y(e.target), offset: e.pathOptions?.offset, row: e.data.labelRow }),
        ];
      }),
    );
    // Level with where it leaves; the nearer of two from one state a line
    // further from the loops, which here run up.
    expect(at.get("pushback:far")!.y).toBe(570 + 45);
    expect(at.get("pushback:near")!.y).toBe(570 + 45 + 18);
    // One down and one up from the same state do not meet: both are level.
    expect(at.get("pushback:other")!.y).toBe(190 + 45);
    for (const e of toFlowEdges(m, [])) expect(at.get(e.data.on)!.x).toBe(220 + e.pathOptions!.offset + 8);
  });

  it("starts a side label outside the loop, past the wider of the two states", () => {
    const p = { sourceX: 200, sourceY: 300, targetX: 240, targetY: 0, offset: 60 };
    expect(sideLoopLabel(p)).toEqual({ x: 308, y: 300 });
    expect(sideLoopLabel({ ...p, row: 1 })).toEqual({ x: 308, y: 318 });
    expect(sideLoopLabel({ ...p, targetY: 600, row: 1 })).toEqual({ x: 308, y: 282 });
  });

  it("takes a clear way straight back when a loop's label would reach the next column", () => {
    const at = { a: { x: 0, y: 0 }, b: { x: 0, y: 260 }, c: { x: 340, y: 260 } };
    expect(loops(at, [["b", "a", "pushback:fix"]])).toEqual([beside(30)]);
    expect(loops(at, [["b", "a", "pushback:security findings left"]])[0].slice(0, 2)).toEqual(["s-top", "t-bottom"]);
  });

  it("leaves returns that do not meet on one line", () => {
    expect(loops(column, [["b", "a", "pushback:x"], ["d", "c", "pushback:y"]])).toEqual([beside(30), beside(30)]);
    expect(loops(row, [["b", "a", "pushback:x"], ["d", "c", "pushback:y"]])).toEqual([under(), under()]);
  });

  it("draws the only return of a row as it always was, however long", () => {
    expect(loops(row, [["d", "a", "pushback:x"]])).toEqual([under()]);
    expect(loops(row, [["b", "a", "pushback:x"]])).toEqual([under()]);
  });

  it("crosses the open middle of a ring where there is no room beside the column", () => {
    const ring = { a: { x: 0, y: 0 }, b: { x: 260, y: 190 }, c: { x: 0, y: 380 } };
    expect(loops(ring, [["c", "a", "pushback:x"]])).toEqual([["s-top", "t-bottom", undefined, undefined]]);
  });

  it("leaves a Starter's transitions on its own handles in every arrangement", () => {
    const m = fromDefinition({
      entry: "s",
      states: [
        { state: "s", handler: { kind: "starter", source: { channel: "in" }, fanout: { agent: "w" } } },
        { state: "b", handler: { kind: "agent", agent: "x" } },
      ],
      transitions: [{ from: "s", to: "b", on: "success" }, { from: "b", to: "s", on: "pushback:redo" }],
    });
    for (const pattern of ["line", "snake", "topDown"] as const) {
      const arranged = rearrange(m, pattern);
      const [out, back] = toFlowEdges(arranged, []);
      const into = isBackward(arranged, "s", "b") ? HANDLE.targetBottom : HANDLE.targetLeft;
      expect([out.sourceHandle, out.targetHandle, out.type], pattern).toEqual([AGENT_HANDLE.control, into, "smoothstep"]);
      expect(back.targetHandle, pattern).toBe(HANDLE.targetBottom);
      expect(back.type, pattern).toBe("smoothstep");
    }
  });

  it("draws a line of plain states as it always did: across the row, and returns under it", () => {
    const m = fromDefinition({
      entry: "a",
      states: [
        { state: "a", handler: { kind: "agent", agent: "x" } },
        { state: "b", handler: { kind: "agent", agent: "y", consolidator: "j" } },
        { state: "c", handler: { kind: "agent", agent: "z" } },
        { state: "done", handler: { kind: "terminal" } },
      ],
      transitions: [
        { from: "a", to: "b", on: "success" },
        { from: "b", to: "c", on: "success" },
        { from: "c", to: "b", on: "pushback:redo" },
        { from: "c", to: "a", on: "pushback:restart" },
        { from: "c", to: "done", on: "success" },
      ],
    });
    const edges = toFlowEdges(withLayout(m, autoLayout(m), false), []);
    const across = ["s-right", "t-left", undefined];
    expect(edges.map((e) => [e.sourceHandle, e.targetHandle, e.type])).toEqual([across, across, LOOP, LOOP, across]);
    expect(edges.map((e) => e.label)).toEqual(["", "", "c → b · pushback:redo", "c → a · pushback:restart", ""]);
  });
});

describe("edge direction is visible", () => {
  it("puts an arrowhead on every edge", () => {
    // Without a marker the only cue for direction is node position, which is
    // exactly wrong for a backward edge.
    const edges = toFlowEdges(model, []);
    expect(edges.length).toBeGreaterThan(0);
    for (const e of edges) {
      expect(e.markerEnd.type).toBe("arrowclosed");
    }
  });

  it("lets the arrowhead inherit the edge colour rather than hardcoding one", () => {
    // `context-stroke` keeps success / pushback / conditional arrows matching
    // their line in BOTH themes; a literal colour here would drift from
    // styles.css the first time the palette changed.
    for (const e of toFlowEdges(model, [])) {
      expect(e.markerEnd.color).toBe("context-stroke");
    }
  });
});

describe("fanoutSummary", () => {
  const starter = (fanout: unknown) =>
    fromDefinition({
      entry: "s",
      states: [{ state: "s", handler: { kind: "starter", source: { channel: "in" }, fanout } }],
      transitions: [],
    }).nodes[0];

  it("states the RULE and its ceiling, never a run count", () => {
    // Width is a runtime property (decision C3): per=message means "as many
    // runs as there are messages on the channel", which the canvas cannot know.
    expect(fanoutSummary(starter({ agent: "a", per: "message", max: 8 }))).toBe(
      "one run per message · max 8",
    );
  });

  it("defaults to per=message when `per` is absent, matching the runtime", () => {
    expect(fanoutSummary(starter({ agent: "a", max: 3 }))).toBe("one run per message · max 3");
  });

  it("describes per=once as the single run it is", () => {
    expect(fanoutSummary(starter({ agent: "a", per: "once" }))).toBe("one run · whole batch");
  });

  it("says nothing for a kind that has no wave", () => {
    const m = fromDefinition({
      entry: "s",
      states: [{ state: "s", handler: { kind: "agent", agent: "a" } }],
      transitions: [],
    });
    expect(fanoutSummary(m.nodes[0])).toBeUndefined();
  });
});

describe("toDataEdges", () => {
  // intake ──(raw)──▶ triage ──(triaged)──▶ work
  //                         also a CONTROL edge triage → work, so the two
  //                         relations share a node pair — the case that matters.
  const wired = fromDefinition({
    entry: "intake",
    states: [
      {
        state: "intake",
        handler: { kind: "starter", source: { channel: "inbox" }, fanout: { agent: "a", max: 2 }, sink: { channel: "raw" } },
      },
      {
        state: "triage",
        handler: { kind: "starter", source: { channel: "raw" }, fanout: { agent: "b", max: 2 }, sink: { channel: "triaged" } },
      },
      {
        state: "work",
        handler: { kind: "starter", source: { channel: "triaged" }, fanout: { agent: "c", max: 2 } },
      },
      { state: "shout", handler: { kind: "channel", channel: "raw" } },
      { state: "orphan", handler: { kind: "channel", channel: "nobody-reads-this" } },
    ],
    transitions: [{ from: "triage", to: "work", on: "success" }],
  });

  const views = channelNodes(wired);
  const agents = agentNodes(wired);
  const edges = toDataEdges(views, agents);
  const ch = (name: string) => views.find((v) => v.channel === name)!.id;

  it("routes data through the row: channel → Starter → its agent → channel", () => {
    const pairs = edges.map((e) => `${e.source}→${e.target}`).sort();
    expect(pairs).toEqual(
      [
        // Each Starter dispatches its agent…
        "intake→agent:intake",
        "triage→agent:triage",
        "work→agent:work",
        // …the AGENT publishes, since its runs produced the results…
        `agent:intake→${ch("raw")}`,
        `agent:triage→${ch("triaged")}`,
        // …a publish node, which runs no agent, publishes itself…
        `shout→${ch("raw")}`,
        `orphan→${ch("nobody-reads-this")}`,
        // …and every reader is fed by its channel.
        `${ch("raw")}→triage`,
        `${ch("triaged")}→work`,
        `${ch("inbox")}→intake`,
      ].sort(),
    );
  });

  it("draws a fan-in as ONE junction, not N×M direct edges", () => {
    // Two publishers and one reader of `raw`: three edges through one node.
    // Direct edges would have been two unrelated lines into `triage`.
    const raw = views.find((v) => v.channel === "raw")!;
    expect(raw.publishers).toEqual(["intake", "shout"]);
    expect(raw.readers).toEqual(["triage"]);
    expect(edges.filter((e) => e.data.channel === "raw")).toHaveLength(3);
  });

  it("keeps a channel nothing reads, so a dangling sink is visible", () => {
    // Publishing where nobody listens is legitimate — results parked for a
    // human — but it should be SEEN, not be an invisible absence of an edge.
    const orphan = views.find((v) => v.channel === "nobody-reads-this")!;
    expect(orphan.readers).toEqual([]);
    expect(edges.some((e) => e.source === "orphan")).toBe(true);
  });

  it("keeps a Starter's data on its sides and its control under the row, so they never stack", () => {
    // triage → work exists as a transition AND as data via `triaged` — the
    // case that matters (C1/C9). Data runs through the sides, the transition
    // between the bottom pair.
    const dispatch = edges.find((e) => e.source === "triage")!;
    const into = edges.find((e) => e.target === "work")!;
    const control = toFlowEdges(wired, []).find((e) => e.id === "triage success work")!;
    expect(dispatch.sourceHandle).toBe(HANDLE.dataOut);
    expect(into.targetHandle).toBe(HANDLE.dataIn);
    expect([control.sourceHandle, control.targetHandle]).toEqual([AGENT_HANDLE.control, HANDLE.targetBottom]);
  });

  it("draws a Starter's transitions from its AGENT — the runs hold the outcome, the Starter only dispatches", () => {
    // Regression: `edit → done` was drawn from the Starter itself, a leftover
    // of the design where the Starter ran the agents and collected their
    // output. The edge is still the Starter's transition (id and `from`).
    const control = toFlowEdges(wired, []).find((e) => e.id === "triage success work")!;
    expect(control.source).toBe("agent:triage");
    expect(control.target).toBe("work");
  });

  it("draws a transition that only restates the data path quietly, and a pushback loudly", () => {
    // triage publishes `triaged`, which work reads: the walk's step along it
    // is already on screen as the data row.
    const control = toFlowEdges(wired, []).find((e) => e.id === "triage success work")!;
    expect(control.className).toContain("lb-wf-edge--follows");
    // Beside a data edge it keeps its states: unnamed, it read as a second data path.
    expect(control.label).toBe("triage → work");
    expect(followsData(wired, "triage", "work")).toBe(true);
    // intake → work shares no channel: not a restatement of anything.
    expect(followsData(wired, "intake", "work")).toBe(false);
  });

  it("gives a data edge an id that cannot collide with a transition's", () => {
    const control = toFlowEdges(wired, []).map((e) => e.id);
    for (const e of edges) expect(control).not.toContain(e.id);
    expect(new Set(edges.map((e) => e.id)).size).toBe(edges.length);
  });

  it("names the channel on the NODE, not on every edge", () => {
    for (const e of edges) expect(e.label).toBe("");
    // Every edge through a channel knows it; a dispatch touches none.
    const viaChannel = (e: (typeof edges)[number]) => e.source.startsWith("channel:") || e.target.startsWith("channel:");
    for (const e of edges) expect(!!e.data.channel).toBe(viaChannel(e));
  });

  it("marks derived edges undeletable", () => {
    // The way to remove one is to change a channel name in the inspector.
    for (const e of edges) expect(e.deletable).toBe(false);
  });

  it("draws a starter that republishes to the channel it reads", () => {
    const loop = fromDefinition({
      entry: "s",
      states: [
        {
          state: "s",
          handler: { kind: "starter", source: { channel: "q" }, fanout: { agent: "a", max: 1 }, sink: { channel: "q" } },
        },
      ],
      transitions: [],
    });
    // Drawn rather than suppressed: a real and usually unintended loop.
    const e = toDataEdges(channelNodes(loop), agentNodes(loop)).map((x) => `${x.source}→${x.target}`);
    expect(e).toEqual(["s→agent:s", "agent:s→channel:q", "channel:q→s"]);
  });
});

describe("measured dimensions — what the MiniMap needs", () => {
  // The bug this covers shipped in P0 and was invisible for weeks: a node
  // sizes itself from CSS, so the GRAPH renders correctly with no dimensions
  // at all. The minimap does not — xyflow's nodeHasDimensions reads
  // `measured.width ?? width ?? initialWidth` and renders NOTHING without one,
  // so the overview was an empty box while every node drew fine.
  //
  // This adapter rebuilds every FlowNode from the model on each render, so
  // anything xyflow measured is discarded unless it is handed back.
  const m = fromDefinition({
    entry: "a",
    states: [
      { state: "a", handler: { kind: "agent", agent: "x" } },
      { state: "b", handler: { kind: "terminal" } },
    ],
    transitions: [{ from: "a", to: "b", on: "success" }],
  });

  it("omits `measured` when nothing has been measured yet", () => {
    expect(toFlowNodes(m, [])[0].measured).toBeUndefined();
  });

  it("hands measured dimensions back to xyflow", () => {
    const nodes = toFlowNodes(m, [], null, { a: { width: 170, height: 80 } });
    expect(nodes.find((n) => n.id === "a")!.measured).toEqual({ width: 170, height: 80 });
    // Only the node that was measured — a guessed default for the rest would
    // put wrongly-sized rectangles in the overview.
    expect(nodes.find((n) => n.id === "b")!.measured).toBeUndefined();
  });

  it("returns the SAME map when dimensions are unchanged", () => {
    // Identity, not equality: the map feeds the node array, which xyflow
    // measures, which emits changes. A fresh object each time loops.
    const prev = { a: { width: 170, height: 80 } };
    expect(mergeMeasured(prev, { a: { width: 170, height: 80 } })).toBe(prev);
  });

  it("returns a NEW map when a node resized or a new one appeared", () => {
    const prev = { a: { width: 170, height: 80 } };
    expect(mergeMeasured(prev, { a: { width: 171, height: 80 } })).not.toBe(prev);
    expect(mergeMeasured(prev, { b: { width: 10, height: 10 } })).toEqual({
      a: { width: 170, height: 80 },
      b: { width: 10, height: 10 },
    });
  });
});

describe("hookLabels (RFC DK-P4c)", () => {
  const nodeWith = (handler: Record<string, unknown>) =>
    fromDefinition({ entry: "s", states: [{ state: "s", handler }], transitions: [] }).nodes[0];

  it("labels each hook by event and name, tool hooks first as the runtime chains them", () => {
    const n = nodeWith({
      kind: "agent",
      agent: "a",
      hooks: { agent_stop: ["cite-sources@3"], pre: ["deny-internal-http"] },
      tool_hooks: { WebFetch: { pre: [{ name: "url-gate", url: "https://x.example/hook?token=s3cr3t" }] } },
    });
    expect(hookLabels(n)).toEqual([
      "WebFetch pre: url-gate",
      "agent_stop: cite-sources@3",
      "pre: deny-internal-http",
    ]);
  });

  it("never carries an inline webhook's URL or headers onto the face", () => {
    const n = nodeWith({
      kind: "agent",
      agent: "a",
      hooks: {
        pre: [{ name: "gate", url: "https://x.example/h?token=s3cr3t", headers: { "X-Key": "$cred:k" } }],
      },
    });
    const text = hookLabels(n).join(" ");
    expect(text).not.toContain("s3cr3t");
    expect(text).not.toContain("$cred");
    expect(text).not.toContain("https://");
  });

  it("is empty for a node with no hooks", () => {
    expect(hookLabels(nodeWith({ kind: "agent", agent: "a" }))).toEqual([]);
  });
});

describe("an Input's `publish` — the walk's input, put on a channel (loomcycle #1577)", () => {
  const team = (publish?: string) =>
    fromDefinition({
      entry: "form",
      states: [
        { state: "form", handler: { kind: "input", ...(publish ? { publish: { channel: publish } } : {}) } },
        { state: "research", handler: { kind: "starter", source: { channel: "pcparts-in" }, fanout: { agent: "r", max: 1 } } },
      ],
      transitions: [{ from: "form", to: "research", on: "success" }],
    });

  it("is drawn as an ordinary data edge, Input → channel — it is the definition, not the canvas acting", () => {
    const m = team("pcparts-in");
    const e = toDataEdges(channelNodes(m)).find((x) => x.source === "form");
    expect([e?.target, e?.sourceHandle, e?.className]).toEqual(["channel:pcparts-in", HANDLE.dataOut, "lb-wf-edge lb-wf-edge--data"]);
  });

  it("makes Input → Starter follow that data, so the transition is drawn quietly", () => {
    expect(followsData(team("pcparts-in"), "form", "research")).toBe(true);
  });

  it("draws nothing from an Input that publishes nowhere", () => {
    const m = team();
    expect(toDataEdges(channelNodes(m)).some((x) => x.source === "form")).toBe(false);
    expect(followsData(m, "form", "research")).toBe(false);
  });
});

describe("markTaken", () => {
  it("marks only the transitions a walk took — never a data edge", () => {
    const m = fromDefinition({
      entry: "a",
      states: [
        { state: "a", handler: { kind: "agent", agent: "x" } },
        { state: "b", handler: { kind: "agent", agent: "y" } },
        { state: "done", handler: { kind: "terminal" } },
      ],
      transitions: [
        { from: "a", to: "b", on: "success" },
        { from: "b", to: "a", on: "pushback:redo" },
        { from: "b", to: "done", on: "success" },
      ],
    });
    const edges = markTaken(toFlowEdges(m, []), new Set(["a success b"]));
    expect(edges.filter((e) => e.className?.includes("lb-wf-edge--taken")).map((e) => e.id)).toEqual(["a success b"]);
    expect(markTaken(edges, undefined)).toBe(edges);
  });
});

describe("clearLabels", () => {
  const team = (on: string, nodes: Record<string, { x: number; y: number }>) =>
    fromDefinition({
      entry: "a",
      states: Object.keys(nodes).map((state) => ({ state, handler: { kind: "agent", agent: "x" } })),
      transitions: [{ from: "a", to: "b", on }],
      layout: { nodes },
    });
  const a = { x: 0, y: 600 };
  const b = { x: 100, y: 0 };
  const run = (m: ReturnType<typeof team>, more: { id: string; position: { x: number; y: number } }[] = []) =>
    clearLabels(toFlowEdges(m, []), [...m.nodes, ...more])[0];

  it("leaves xyflow's own edge where the middle is clear", () => {
    const m = team("pushback:redo", { a, b });
    expect(run(m)).toEqual(toFlowEdges(m, [])[0]);
    const row = team("conditional:a rather long one", { a: { x: 0, y: 0 }, b: { x: 340, y: 0 } });
    expect(run(row).type).toBeUndefined();
  });

  it("moves a label off a state in the middle, to the nearest clear place", () => {
    const e = run(team("pushback:redo", { a, b, c: { x: 60, y: 285 } }));
    expect([e.type, e.data.labelAt]).toEqual(["clearLabel", 0.4]);
    // Towards the other end when the near one is covered too.
    const f = run(team("pushback:redo", { a, b, c: { x: 60, y: 285 }, d: { x: 60, y: 380 } }));
    expect([f.type, f.data.labelAt]).toEqual(["clearLabel", 0.7]);
  });

  it("moves it off a binding or a variable as well", () => {
    expect(run(team("pushback:redo", { a, b }), [{ id: "var:v", position: { x: 60, y: 285 } }]).type).toBe("clearLabel");
  });

  it("leaves it when no place is clear, and when there is nothing written", () => {
    const wall = [90, 180, 270, 360, 450, 510].map((y, i) => ({ id: `w${i}`, position: { x: 60, y } }));
    expect(run(team("pushback:redo", { a, b }), wall).type).toBeUndefined();
    expect(run(team("success", { a, b, c: { x: 60, y: 285 } })).type).toBeUndefined();
  });

  it("finds the points of the very curve xyflow draws", () => {
    for (const [sourcePosition, targetPosition] of [
      [Position.Top, Position.Bottom],
      [Position.Right, Position.Left],
      [Position.Left, Position.Right],
      [Position.Bottom, Position.Top],
    ]) {
      const ends = { sourceX: 10, sourceY: 20, sourcePosition, targetX: 310, targetY: -180, targetPosition };
      const [, x, y] = getBezierPath(ends);
      expect(pointOnCurve(ends, 0.5).x).toBeCloseTo(x);
      expect(pointOnCurve(ends, 0.5).y).toBeCloseTo(y);
      expect(pointOnCurve(ends, 0)).toEqual({ x: 10, y: 20 });
      expect(pointOnCurve(ends, 1)).toEqual({ x: 310, y: -180 });
    }
  });
});

describe("toVariableEdges", () => {
  const m = fromDefinition({
    entry: "research",
    states: [
      { state: "research", handler: { kind: "starter", source: { channel: "in" }, fanout: { agent: "r", max: 1 }, capture: { notes: "$.results[0].output" } } },
      { state: "edit", handler: { kind: "agent", agent: "e", input_template: "Notes: ${var.notes}", system_prompt: "Use ${var.notes}" } },
    ],
    transitions: [{ from: "research", to: "edit", on: "success" }],
  });

  it("curves, so lines from one block do not merge into a shared run", () => {
    // No type is xyflow's default, the bezier.
    expect(toVariableEdges(variableNodes(m), m.nodes, "var:notes").map((e) => e.type)).toEqual([undefined, undefined]);
  });

  it("draws only the lines of the selected variable or state", () => {
    const drawn = (selected?: string | null) => toVariableEdges(variableNodes(m), m.nodes, selected).map((e) => e.id);
    const set = "var:research > var:notes";
    const read = "var:var:notes > edit";
    expect(drawn("var:notes")).toEqual([set, read]);
    expect(drawn("research")).toEqual([set]);
    expect(drawn("edit")).toEqual([read]);
  });

  it("draws every variable a state reads or sets, and nothing of the others", () => {
    const two = fromDefinition({
      entry: "a",
      states: [
        { state: "a", handler: { kind: "agent", agent: "x", capture: { out: "$.v" }, input_template: "${var.p} ${var.q}" } },
        { state: "b", handler: { kind: "agent", agent: "x", input_template: "${var.out} ${var.q}" } },
        { state: "c", handler: { kind: "terminal" } },
      ],
      transitions: [],
      vars: { p: "", q: "" },
    });
    const ends = (selected: string) =>
      toVariableEdges(variableNodes(two), two.nodes, selected).map((e) => `${e.source} ${e.target}`).sort();
    expect(ends("a")).toEqual(["a var:out", "var:p a", "var:q a"]);
    expect(ends("b")).toEqual(["var:out b", "var:q b"]);
    expect(ends("c")).toEqual([]);
    expect(ends("var:q")).toEqual(["var:q a", "var:q b"]);
  });

  it("draws none with nothing selected, or something that is neither", () => {
    for (const selected of [undefined, null, "channel:in", "binding:document:/d"]) {
      expect(toVariableEdges(variableNodes(m), m.nodes, selected)).toEqual([]);
    }
  });

  it("draws source → variable and variable → each state that reads it", () => {
    const edges = toVariableEdges(variableNodes(m), m.nodes, "var:notes");
    // One edge per state, however many of its fields name the variable.
    expect(edges.map((e) => [e.source, e.target, e.sourceHandle, e.targetHandle])).toEqual([
      ["research", "var:notes", HANDLE.sourceVar, "v-in-top"],
      ["var:notes", "edit", "v-out", HANDLE.targetBind],
    ]);
    expect(edges.every((e) => e.deletable === false)).toBe(true);
  });

  /** "a" sets the variable and reads it; the variable's corner stands at `at`
   *  from the state's. */
  const around = (x: number, y: number) => {
    const one = fromDefinition({
      entry: "a",
      states: [{ state: "a", handler: { kind: "agent", agent: "x", capture: { v: "$.v" }, input_template: "${var.v}" } }],
      transitions: [],
      layout: { nodes: { a: { x: 0, y: 0 }, "var:v": { x, y } } },
    });
    return toVariableEdges(variableNodes(one), one.nodes, "var:v").map((e) => [e.sourceHandle, e.targetHandle]);
  };

  it("joins the sides that face each other, wherever the block stands", () => {
    expect(around(0, 300)).toEqual([["s-var", "v-in-top"], ["v-out", "t-bind"]]);
    expect(around(0, -300)).toEqual([["s-var-top", "v-in-bottom"], ["v-out-bottom", "t-bind-top"]]);
    expect(around(500, 50)).toEqual([["s-var-right", "v-in"], ["v-out-left", "t-bind-right"]]);
    // On the left, a state has no side for it: its top or bottom, by which of
    // the two is higher.
    expect(around(-500, -50)).toEqual([["s-var-top", "v-in-right"], ["v-out-right", "t-bind-top"]]);
  });

  it("leaves a block below a long row by its top, however far the state", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    const row = fromDefinition({
      entry: "a",
      states: ids.map((state) => ({ state, handler: { kind: "agent", agent: "x", input_template: "${var.v}" } })),
      transitions: [],
      vars: { v: "" },
      layout: { nodes: Object.fromEntries(ids.map((id, i) => [id, { x: i * 340, y: 0 }])) },
    });
    const edges = toVariableEdges(variableNodes(row), row.nodes, "var:v");
    expect(edges).toHaveLength(6);
    for (const e of edges) expect([e.sourceHandle, e.targetHandle]).toEqual(["v-out", HANDLE.targetBind]);
  });

  it("sends every line of a block to the right of the team out to the left", () => {
    const at = {
      high: { x: 0, y: 0 },
      low: { x: 0, y: 1000 },
      // Two in one row: the line to the further one goes past the nearer.
      far: { x: -340, y: 400 },
      near: { x: 0, y: 400 },
    };
    const m = fromDefinition({
      entry: "high",
      states: Object.keys(at).map((state) => ({ state, handler: { kind: "agent", agent: "x", input_template: "${var.v}" } })),
      transitions: [],
      layout: { nodes: { ...at, "var:v": { x: 460, y: 500 } } },
    });
    const edges = toVariableEdges(variableNodes(m), m.nodes, "var:v");
    expect(edges.map((e) => [e.target, e.sourceHandle, e.targetHandle])).toEqual([
      ["high", "v-out-left", "t-bind-right"],
      ["low", "v-out-left", "t-bind-right"],
      ["far", "v-out-left", "t-bind"],
      ["near", "v-out-left", "t-bind-right"],
    ]);
  });

  it("goes by measured sizes: a tall state's centre is lower", () => {
    const tall = fromDefinition({
      entry: "a",
      states: [{ state: "a", handler: { kind: "agent", agent: "x", input_template: "${var.v}" } }],
      transitions: [],
      layout: { nodes: { a: { x: 0, y: 0 }, "var:v": { x: -500, y: 50 } } },
    });
    const target = (measured?: Measured) => toVariableEdges(variableNodes(tall), tall.nodes, "a", measured)[0].targetHandle;
    expect(target()).toBe(HANDLE.targetBind);
    expect(target({ a: { width: 220, height: 400 } })).toBe(HANDLE.targetBindTop);
  });
});

describe("toBindingEdges", () => {
  const edge = (x: number, y: number) => {
    const m = fromDefinition({
      entry: "a",
      states: [{ state: "a", handler: { kind: "agent", agent: "x", system_prompt: "{{document:/d}}" } }],
      transitions: [],
      layout: { nodes: { a: { x: 0, y: 0 }, "binding:document:/d": { x, y } } },
    });
    const [e] = toBindingEdges(bindingNodes(m), m.nodes);
    return [e.sourceHandle, e.targetHandle, e.type];
  };

  it("rises from a binding below its state, and turns to face one it stands beside or above", () => {
    expect(edge(0, 170)).toEqual(["b-out", "t-bind", "smoothstep"]);
    expect(edge(900, 170)).toEqual(["b-out", "t-bind", "smoothstep"]);
    expect(edge(260, 0)).toEqual(["b-out-left", "t-bind", "smoothstep"]);
    expect(edge(-290, 0)).toEqual(["b-out-right", "t-bind", "smoothstep"]);
    expect(edge(0, -170)).toEqual(["b-out-bottom", "t-bind-top", "smoothstep"]);
  });
});

describe("minimapClass", () => {
  it("gives a variable and its frame classes of their own, not an unset state's", () => {
    expect(minimapClass({ type: "variable", data: {} })).toBe("is-variable");
    expect(minimapClass({ type: "variableFrame", data: {} })).toBe("is-frame");
    const [code, , ship] = toFlowNodes(model, []);
    expect([code, ship].map(minimapClass)).toEqual(["is-agent", "is-opaque"]);
  });
});

describe("toVariableFrameNode", () => {
  const frame = { position: { x: 1, y: 2 }, width: 300, height: 120 };

  it("sits under everything and is no state: not selectable, deletable or connectable", () => {
    expect(toVariableFrameNode(frame, true)).toMatchObject({
      type: "variableFrame",
      position: { x: 1, y: 2 },
      width: 300,
      height: 120,
      zIndex: -1,
      draggable: true,
      selectable: false,
      deletable: false,
      connectable: false,
    });
  });

  it("is drawn but stays put on a canvas that cannot be edited", () => {
    expect(toVariableFrameNode(frame, false).draggable).toBe(false);
  });
});

describe("a limited transition", () => {
  it("says how often it may be taken, on the edge and in its name", () => {
    const m = fromDefinition({
      entry: "a",
      states: [
        { state: "a", handler: { kind: "agent", agent: "x" } },
        { state: "b", handler: { kind: "agent", agent: "y" } },
        { state: "end", handler: { kind: "terminal" } },
      ],
      transitions: [
        { from: "a", to: "b", on: "success", max_takes: 2 },
        { from: "b", to: "a", on: "pushback:rework", max_takes: 3 },
        { from: "b", to: "end", on: "success" },
      ],
    });
    const edges = toFlowEdges(m, []);
    expect(edges[0].label).toBe("×2");
    expect(edges[0].ariaLabel).toBe("a → b ×2");
    expect(edges[1].ariaLabel).toBe("b → a · pushback:rework ×3");
    expect(edges[2].ariaLabel).toBe("b → end");
  });
});

describe("where a used-up limit leads", () => {
  const m = fromDefinition({
    entry: "develop",
    states: [
      { state: "develop", handler: { kind: "agent", agent: "dev" }, max_iterations: 6, on_exhausted: "ask" },
      { state: "review", handler: { kind: "agent", agent: "reviewer" }, on_exhausted: "ask" },
      { state: "ask", handler: { kind: "agent", agent: "lead" } },
      { state: "done", handler: { kind: "terminal" } },
    ],
    transitions: [
      { from: "develop", to: "review", on: "success" },
      { from: "review", to: "develop", on: "pushback:rework", max_takes: 3, on_exhausted: "ask" },
      { from: "review", to: "done", on: "success", max_takes: 2, on_exhausted: "gone" },
      { from: "ask", to: "done", on: "success" },
    ],
  });

  it("draws one edge per pair of states, naming everything that leads there, and none for a route that does not resolve", () => {
    const edges = toLimitEdges(m);
    expect(edges.map((e) => [e.source, e.target, e.label])).toEqual([
      ["develop", "ask", "develop ×6"],
      ["review", "ask", "review, pushback:rework ×3"],
    ]);
    expect(edges[1].ariaLabel).toBe("review → ask · used up: review, pushback:rework ×3");
    expect(edges.every((e) => e.deletable === false && e.className.includes("lb-wf-edge--limit"))).toBe(true);
  });

  it("goes with the transitions when they are switched off", () => {
    const all = [...toFlowEdges(m, []), ...toLimitEdges(m)];
    expect(visibleEdges(all, true)).toHaveLength(all.length);
    expect(visibleEdges(all, false)).toEqual([]);
  });
});

describe("what a walk has used of a limit", () => {
  it("replaces the definition's mark with the walk's count, on the transition it belongs to", () => {
    const m = fromDefinition({
      entry: "a",
      states: [
        { state: "a", handler: { kind: "agent", agent: "x" } },
        { state: "b", handler: { kind: "agent", agent: "y" } },
        { state: "end", handler: { kind: "terminal" } },
      ],
      transitions: [
        { from: "a", to: "b", on: "success", max_takes: 2 },
        { from: "b", to: "a", on: "pushback:rework", max_takes: 3 },
        { from: "b", to: "end", on: "success" },
      ],
    });
    const edges = markTakes(toFlowEdges(m, []), [
      { from: "a", on: "success", to: "b", taken: 1, max: 2 },
      // A start gave this walk another number than the definition's.
      { from: "b", on: "pushback:rework", to: "a", taken: 1, max: 5 },
    ]);
    expect(edges[0].label).toBe("1/2");
    expect(edges[1].ariaLabel).toBe("b → a · pushback:rework 1/5");
    expect(edges[2].ariaLabel).toBe("b → end");
    expect(markTakes(edges, undefined)).toBe(edges);
  });
});
