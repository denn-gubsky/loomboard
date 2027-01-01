import { describe, expect, it } from "vitest";
import { forkOverlay } from "./fork";
import { fromDefinition, toDefinition } from "./model";
import {
  declareVariable,
  moveVariable,
  moveVariables,
  nextVariableName,
  setVariableDefault,
  undeclareVariable,
  VARIABLE_FRAME_PADDING,
  variableFindings,
  variableFrame,
  variableNodes,
} from "./variables";
import { blockTopBelow, VARIABLE_CELL, variableGrid } from "./variableBlock";


// The screenshot team: draft → edit → published, with a revise loop.
const blog = (edit: Record<string, unknown> = {}) =>
  fromDefinition({
    entry: "draft",
    states: [
      { state: "draft", handler: { kind: "agent", agent: "marketing/writer" } },
      { state: "edit", handler: { kind: "agent", agent: "marketing/editor", ...edit } },
      { state: "published", handler: { kind: "terminal" } },
    ],
    transitions: [
      { from: "draft", to: "edit", on: "success" },
      { from: "edit", to: "draft", on: "pushback:revise" },
      { from: "edit", to: "published", on: "success" },
    ],
  });

const byName = (m: ReturnType<typeof blog>) => new Map(variableNodes(m).map((v) => [v.name, v]));

describe("variableNodes", () => {
  it("draws a variable a prompt reads, with who reads it — and no source when nothing sets it", () => {
    const v = byName(blog({ input_template: "Tone: ${var.tone}. Audience: ${var.audience:-everyone}." }));
    expect(v.get("tone")).toMatchObject({ id: "var:tone", sources: [], readers: [{ state: "edit", field: "input_template" }] });
    expect(v.get("audience")!.readers).toHaveLength(1);
  });

  it("names each source: asked at Start, captured from a state, set by a vars step", () => {
    const m = fromDefinition({
      entry: "form",
      states: [
        {
          state: "form",
          handler: { kind: "input", schema: { type: "object", properties: { tone: { type: "string" } } }, capture: { tone: "$.tone", whole: "$" } },
        },
        {
          state: "research",
          handler: { kind: "starter", source: { channel: "in" }, fanout: { agent: "r", max: 1 }, binds: { part: "$.part" }, capture: { notes: "$.results[0].output" } },
        },
        { state: "limits", handler: { kind: "vars", set: { max_words: "100" } } },
        { state: "done", handler: { kind: "terminal" } },
      ],
      transitions: [
        { from: "form", to: "research", on: "success" },
        { from: "research", to: "limits", on: "success" },
        { from: "limits", to: "done", on: "success" },
      ],
    });
    const v = new Map(variableNodes(m).map((x) => [x.name, x.sources]));
    expect(v.get("tone")).toEqual([{ kind: "start", state: "form", field: "tone" }]);
    // A capture on the form that is not a field read is the author's own.
    expect(v.get("whole")).toEqual([{ kind: "capture", state: "form", path: "$" }]);
    expect(v.get("part")).toEqual([{ kind: "capture", state: "research", path: "$.part" }]);
    expect(v.get("notes")).toEqual([{ kind: "capture", state: "research", path: "$.results[0].output" }]);
    expect(v.get("max_words")).toEqual([{ kind: "set", state: "limits" }]);
  });

  it("reads an input Starter's form from its `binds`, and its results from `capture`", () => {
    const m = fromDefinition({
      entry: "research",
      states: [
        {
          state: "research",
          handler: {
            kind: "starter",
            source: { kind: "input", channel: "" },
            schema: { type: "object", properties: { chunk_id: { type: "string" } } },
            fanout: { agent: "r", max: 1 },
            binds: { chunk_id: "$.chunk_id" },
            capture: { research: "$.results[0].output" },
          },
        },
        { state: "done", handler: { kind: "terminal" } },
      ],
      transitions: [{ from: "research", to: "done", on: "success" }],
    });
    const v = new Map(variableNodes(m).map((x) => [x.name, x.sources]));
    expect(v.get("chunk_id")).toEqual([{ kind: "start", state: "research", field: "chunk_id" }]);
    expect(v.get("research")).toEqual([{ kind: "capture", state: "research", path: "$.results[0].output" }]);
  });

  it("keeps a position the operator dragged it to", () => {
    const m = { ...blog({ input_template: "${var.tone}" }), derivedPositions: { "var:tone": { x: 7, y: 9 } } };
    expect(variableNodes(m)[0]).toMatchObject({ position: { x: 7, y: 9 }, placed: true });
  });

  it("stands the unplaced ones together in one grid under the states, in declaration order", () => {
    // Regression: each went under its own readers and was pushed right off the
    // last, so a team with many variables got a second row as wide as itself.
    const m = many(7);
    const views = variableNodes(m);
    expect(views.map((v) => v.name)).toEqual(["v1", "v2", "v3", "v4", "v5", "v6", "v7"]);
    expect(views.map((v) => v.position)).toEqual(variableGrid(7, blockTopBelow(m.nodes.map((n) => n.position))));
    expect(new Set(views.map((v) => v.position.x)).size).toBe(3);
    expect(views.every((v) => !v.placed)).toBe(true);
  });

  it("gives a placed variable no cell: the others close up", () => {
    const m = { ...many(3), derivedPositions: { "var:v2": { x: -500, y: -40 } } };
    const grid = variableGrid(2, blockTopBelow(m.nodes.map((n) => n.position)));
    expect(variableNodes(m).map((v) => [v.position, v.placed])).toEqual([
      [grid[0], false],
      [{ x: -500, y: -40 }, true],
      [grid[1], false],
    ]);
  });
});

/** The screenshot team with `count` declared variables, v1, v2, … */
const many = (count: number) => {
  let m = blog();
  for (let i = 1; i <= count; i++) m = declareVariable(m, `v${i}`);
  return m;
};

describe("variableFrame", () => {
  const at = { "var:v1": { x: 100, y: 200 }, "var:v2": { x: 400, y: 260 } };
  const views = variableNodes({ ...many(2), derivedPositions: at });
  const { side, top } = VARIABLE_FRAME_PADDING;

  it("is the variables' bounding box, by their measured sizes, and its padding", () => {
    const sizes = { "var:v1": { width: 150, height: 180 }, "var:v2": { width: 160, height: 70 } };
    expect(variableFrame(views, sizes)).toEqual({
      position: { x: 100 - side, y: 200 - top },
      width: 460 + 2 * side,
      height: 180 + top + side,
    });
  });

  it("counts a variable not measured yet as one cell", () => {
    expect(variableFrame(views)).toEqual({
      position: { x: 100 - side, y: 200 - top },
      width: 300 + VARIABLE_CELL.x + 2 * side,
      height: 60 + VARIABLE_CELL.y + top + side,
    });
  });

  it("is absent when the team has no variables", () => {
    expect(variableFrame(variableNodes(blog()))).toBeUndefined();
  });
});

describe("moveVariables", () => {
  it("moves every variable by the frame's step, placed or not, and lands the frame where it was dropped", () => {
    const m = { ...many(3), derivedPositions: { "var:v2": { x: -500, y: 90 } } };
    const before = variableNodes(m);
    const from = variableFrame(before)!.position;
    const next = moveVariables(m, { x: from.x + 30, y: from.y - 12 });
    const after = variableNodes(next);
    expect(after.map((v) => v.position)).toEqual(before.map((v) => ({ x: v.position.x + 30, y: v.position.y - 12 })));
    expect(after.every((v) => v.placed)).toBe(true);
    expect(variableFrame(after)!.position).toEqual({ x: from.x + 30, y: from.y - 12 });
    expect(next.nodes).toBe(m.nodes);
  });

  it("is saved as the variables' own whole-number positions, with nothing for the frame", () => {
    const m = many(2);
    const from = variableFrame(variableNodes(m))!.position;
    const next = { ...moveVariables(m, { x: from.x + 0.4, y: from.y + 10.6 }), layoutDirty: true };
    const saved = (toDefinition(next).layout as { nodes: Record<string, { x: number; y: number }> }).nodes;
    expect(Object.keys(saved).sort()).toEqual(["draft", "edit", "published", "var:v1", "var:v2"]);
    for (const p of Object.values(saved)) expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true);
  });

  it("leaves a team with no variables alone", () => {
    const m = blog();
    expect(moveVariables(m, { x: 5, y: 5 })).toBe(m);
  });
});

describe("moveVariable", () => {
  it("moves the one and leaves every other where it stood, placed or not", () => {
    const m = many(5);
    const before = variableNodes(m);
    const after = variableNodes(moveVariable(m, "var:v1", { x: -900, y: 40 }));
    expect(after.map((v) => v.position)).toEqual(before.map((v) => (v.id === "var:v1" ? { x: -900, y: 40 } : v.position)));
    expect(after.every((v) => v.placed)).toBe(true);
  });
});

describe("a variable added after the others were placed", () => {
  it("stands under them, not on one", () => {
    const m = many(3);
    const first = variableNodes(m)[0];
    const added = variableNodes(declareVariable(moveVariable(m, first.id, first.position), "late"));
    const late = added.find((v) => v.name === "late")!;
    expect(late.position.y).toBe(Math.max(...added.filter((v) => v !== late).map((v) => v.position.y)) + 100);
  });
});

describe("variableFindings", () => {
  it("flags a variable nothing sets — it expands to empty — and nothing else", () => {
    const m = blog({ input_template: "Tone: ${var.tone}" });
    const [f] = variableFindings(variableNodes(m));
    expect(f).toMatchObject({ level: "info", nodeId: "edit" });
    expect(f.message).toContain("${var.tone}");
    const declared = declareVariable(m, "tone");
    expect(variableFindings(variableNodes(declared))).toEqual([]);
  });
});

describe("declared variables (the team's `vars`, RFC DV)", () => {
  it("draws a declared variable with its default — a source, no graph edge, and no start-form field", () => {
    const m = declareVariable(blog({ input_template: "Tone: ${var.tone}" }), "tone", "formal");
    const tone = variableNodes(m).find((v) => v.name === "tone")!;
    expect(tone.sources).toEqual([{ kind: "declared", value: "formal" }]);
    expect(tone.readers).toEqual([{ state: "edit", field: "input_template" }]);
    // The graph is untouched: no Input entry is added for it any more.
    expect(m.entry).toBe("draft");
    expect(toDefinition(m).vars).toEqual({ tone: "formal" });
  });

  it("declares once, edits the default, and removes it", () => {
    const m = declareVariable(blog(), "tone", "formal");
    expect(declareVariable(m, "tone", "warm")).toBe(m);
    expect(toDefinition(setVariableDefault(m, "tone", "warm")).vars).toEqual({ tone: "warm" });
    expect(toDefinition(undeclareVariable(m, "tone")).vars).toBeUndefined();
  });

  it("the save sends vars: {} when the last declared variable is removed — a fork that omits `vars` keeps the parent's", () => {
    const savedDef = { ...toDefinition(blog()), vars: { tone: "formal" } };
    const cleared = undeclareVariable(fromDefinition(savedDef), "tone");
    expect("vars" in toDefinition(cleared)).toBe(false);
    expect(forkOverlay(savedDef, toDefinition(cleared)).vars).toEqual({});
    // An untouched definition with no `vars` gains none.
    expect("vars" in toDefinition(blog())).toBe(false);
  });
});

describe("nextVariableName", () => {
  it("is the first free var<N>", () => {
    expect(nextVariableName([])).toBe("var1");
    const m = declareVariable(blog(), "var1");
    expect(nextVariableName(variableNodes(m))).toBe("var2");
  });
});
