import { describe, expect, it } from "vitest";
import { autoLayout, COLUMN_WIDTH } from "./layout";
import { arrange, LAYOUT_PATTERNS, rearrange, type ArrangeOptions, type LayoutPattern } from "./layouts";
import { bindingNodes } from "./bindings";
import { edgeSides } from "./routes";
import { fromDefinition, toDefinition, type XY } from "./model";
import { variableNodes } from "./variables";

/** `count` agent states in a row, `vars` declared variables. */
function team(count: number, vars = 0) {
  const ids = Array.from({ length: count }, (_, i) => `s${i}`);
  return fromDefinition({
    entry: ids[0] ?? "",
    states: ids.map((state) => ({ state, handler: { kind: "agent", agent: "x" } })),
    transitions: ids.slice(1).map((to, i) => ({ from: ids[i], to, on: "success" })),
    vars: Object.fromEntries(Array.from({ length: vars }, (_, i) => [`v${i}`, ""])),
  });
}

const walk = (pos: Record<string, XY>, count: number) => Array.from({ length: count }, (_, i) => pos[`s${i}`]);
const overlap = (a: XY, b: XY, w = 220, h = 110) => Math.abs(a.x - b.x) < w && Math.abs(a.y - b.y) < h;
const centre = (p: XY) => ({ x: p.x + 110, y: p.y + 55 });
const COUNTS = [1, 2, 3, 6, 12];
/** The shapes with the variables beside them, and the gap between. */
const BESIDE: [LayoutPattern, ArrangeOptions, number][] = [
  ["snake", {}, 160],
  ["topDown", {}, 240],
  ["circle", {}, 240],
  ["polygon", { sides: 3 }, 240],
  ["polygon", { sides: 4 }, 240],
];

describe("arrange", () => {
  // A Starter pipeline has derived nodes (channels, agents) besides its states.
  const pipeline = fromDefinition({
    entry: "s",
    states: [
      { state: "s", handler: { kind: "starter", source: { channel: "in" }, fanout: { agent: "w" }, sink: { channel: "out" } } },
      { state: "done", handler: { kind: "terminal" } },
    ],
    transitions: [{ from: "s", to: "done", on: "success" }],
    vars: { topic: "a", tone: "b" },
  });

  it("places autoLayout's nodes and the variables, in whole numbers, the same way twice", () => {
    const ids = [...Object.keys(autoLayout(pipeline)), "var:topic", "var:tone"].sort();
    for (const pattern of LAYOUT_PATTERNS) {
      const pos = arrange(pipeline, pattern);
      expect(Object.keys(pos).sort(), pattern).toEqual(ids);
      for (const p of Object.values(pos)) {
        expect(Number.isInteger(p.x) && Number.isInteger(p.y), pattern).toBe(true);
      }
      expect(arrange(pipeline, pattern)).toEqual(pos);
    }
  });

  it("leaves `line` as autoLayout has it", () => {
    expect(arrange(team(6), "line")).toEqual(autoLayout(team(6)));
  });

  it("never stacks two nodes, variables included", () => {
    for (const count of COUNTS) {
      for (const vars of [0, 1, 5]) {
        const variants: [LayoutPattern, ArrangeOptions][] = [
          ...LAYOUT_PATTERNS.map((p): [LayoutPattern, ArrangeOptions] => [p, {}]),
          ...[3, 4, 5, 6, 7, 8].map((sides): [LayoutPattern, ArrangeOptions] => ["polygon", { sides }]),
        ];
        for (const [pattern, options] of variants) {
          const entries = Object.entries(arrange(team(count, vars), pattern, options));
          expect(entries).toHaveLength(count + vars);
          entries.forEach(([a, p], i) => {
            for (const [b, q] of entries.slice(i + 1)) {
              // Two variable cells are 100 apart by design.
              const height = a.startsWith("var:") && b.startsWith("var:") ? 100 : 110;
              expect(overlap(p, q, 220, height), `${pattern} ${options.sides ?? ""} n=${count}: ${a} on ${b}`).toBe(false);
            }
          });
        }
      }
    }
  });

  it("handles a team with no states, with and without variables", () => {
    for (const pattern of LAYOUT_PATTERNS) {
      expect(arrange(team(0), pattern)).toEqual({});
      const only = arrange(team(0, 1), pattern)["var:v0"];
      expect(Number.isInteger(only.x) && Number.isInteger(only.y)).toBe(true);
      const one = arrange(team(1), pattern).s0;
      expect(Number.isInteger(one.x) && Number.isInteger(one.y)).toBe(true);
    }
  });

  it("snakes: rows turn back and consecutive nodes stay adjacent", () => {
    const pos = walk(arrange(team(12), "snake"), 12);
    expect(pos.slice(0, 4).map((p) => p.x)).toEqual([0, 1, 2, 3].map((c) => c * COLUMN_WIDTH));
    expect(pos.slice(4, 8).map((p) => p.x)).toEqual([3, 2, 1, 0].map((c) => c * COLUMN_WIDTH));
    expect(pos.map((p) => p.y)).toEqual([0, 0, 0, 0, 260, 260, 260, 260, 520, 520, 520, 520]);
    pos.slice(1).forEach((p, i) => {
      const dx = Math.abs(p.x - pos[i].x);
      const dy = Math.abs(p.y - pos[i].y);
      expect([dx, dy]).toEqual(dy ? [0, 260] : [COLUMN_WIDTH, 0]);
    });
  });

  it("takes the snake's row length from the count, or as asked", () => {
    const firstRow = (count: number, perRow?: number) =>
      Object.values(arrange(team(count), "snake", { perRow })).filter((p) => p.y === 0).length;
    expect([2, 3, 6, 12, 20].map((n) => firstRow(n))).toEqual([2, 2, 3, 4, 4]);
    expect(firstRow(12, 6)).toBe(6);
  });

  it("puts a circle's first node at the top and goes clockwise", () => {
    const pos = walk(arrange(team(4), "circle"), 4).map(centre);
    const [top, right, bottom, left] = pos;
    expect(top).toEqual({ x: 0, y: -260 });
    expect(right).toEqual({ x: 260, y: 0 });
    expect(bottom).toEqual({ x: 0, y: 260 });
    expect(left).toEqual({ x: -260, y: 0 });
  });

  it("puts a polygon node on every corner, and shares the rest along the sides", () => {
    const pos = walk(arrange(team(6), "polygon", { sides: 3 }), 6).map(centre);
    const [a, ab, b, bc, c, ca] = pos;
    const middle = (p: XY, q: XY, m: XY) => {
      expect(Math.abs((p.x + q.x) / 2 - m.x)).toBeLessThanOrEqual(1);
      expect(Math.abs((p.y + q.y) / 2 - m.y)).toBeLessThanOrEqual(1);
    };
    expect(a.x).toBe(0);
    expect(a.y).toBeLessThan(b.y);
    expect(b.x).toBeGreaterThan(0);
    expect(c.x).toBe(-b.x);
    middle(a, b, ab);
    middle(b, c, bc);
    middle(c, a, ca);
  });

  it("stands four sides square to the screen: clockwise from the top left corner", () => {
    const [a, b, c, d] = walk(arrange(team(4), "polygon", { sides: 4 }), 4).map(centre);
    expect(a.x).toBeLessThan(0);
    expect(a.y).toBeLessThan(0);
    expect(b).toEqual({ x: -a.x, y: a.y });
    expect(c).toEqual({ x: -a.x, y: -a.y });
    expect(d).toEqual({ x: a.x, y: -a.y });
    // With more nodes than corners, every one is on an edge of that rectangle.
    const ring = walk(arrange(team(10), "polygon", { sides: 4 }), 10).map(centre);
    const reach = Math.abs(ring[0].x);
    for (const p of ring) expect(Math.abs(Math.max(Math.abs(p.x), Math.abs(p.y)) - reach)).toBeLessThanOrEqual(1);
  });

  it("clamps a polygon's sides to 3…8, three if not said", () => {
    const m = team(12);
    expect(arrange(m, "polygon", { sides: 1 })).toEqual(arrange(m, "polygon", { sides: 3 }));
    expect(arrange(m, "polygon", { sides: 40 })).toEqual(arrange(m, "polygon", { sides: 8 }));
    expect(arrange(m, "polygon")).toEqual(arrange(m, "polygon", { sides: 3 }));
  });

  it("runs topDown down the walk, and fans a layer out sideways about the spine", () => {
    const ys = walk(arrange(team(6), "topDown"), 6).map((p) => p.y);
    expect(ys).toEqual([0, 190, 380, 570, 760, 950]);
    const fan = arrange(
      fromDefinition({
        entry: "a",
        states: [
          { state: "a", handler: { kind: "agent", agent: "x" } },
          { state: "b1", handler: { kind: "terminal" } },
          { state: "b2", handler: { kind: "terminal" } },
        ],
        transitions: [
          { from: "a", to: "b1", on: "success" },
          { from: "a", to: "b2", on: "pushback:redo" },
        ],
      }),
      "topDown",
    );
    expect(fan.b1).toEqual({ x: -COLUMN_WIDTH / 2, y: 190 });
    expect(fan.b2).toEqual({ x: COLUMN_WIDTH / 2, y: 190 });
  });

  it("sets the variable block below a line", () => {
    const pos = arrange(team(6, 3), "line");
    const lowest = Math.max(...walk(pos, 6).map((p) => p.y));
    for (const id of ["var:v0", "var:v1", "var:v2"]) expect(pos[id].y).toBeGreaterThan(lowest + 110);
  });

  it("sets it to the right of every other shape, half way down", () => {
    for (const [pattern, options, gap] of BESIDE) {
      for (const vars of [1, 10, 11]) {
        const pos = arrange(team(6, vars), pattern, options);
        const states = walk(pos, 6);
        const cells = Array.from({ length: vars }, (_, i) => pos[`var:v${i}`]);
        const xs = cells.map((p) => p.x);
        const ys = cells.map((p) => p.y);
        expect(Math.min(...xs) - Math.max(...states.map((p) => p.x + 220)), pattern).toBe(gap);
        // One column of up to ten, else two.
        expect(new Set(xs).size, pattern).toBe(vars <= 10 ? 1 : 2);
        const middle = (of: number[], height: number) => (Math.min(...of) + Math.max(...of) + height) / 2;
        expect(Math.abs(middle(ys, 100) - middle(states.map((p) => p.y), 110)), pattern).toBeLessThanOrEqual(1);
      }
    }
  });

  it("leaves room for a binding that stands to the right of the shape", () => {
    const m = fromDefinition({
      entry: "a",
      states: ["a", "b"].map((state) => ({ state, handler: { kind: "agent", agent: "x", ...(state === "a" ? { system_prompt: "{{document:/d}}" } : {}) } })),
      transitions: [{ from: "a", to: "b", on: "success" }],
      vars: { v: "" },
    });
    const next = rearrange(m, "topDown");
    const binding = bindingNodes(next)[0].position;
    expect(binding.x).toBeGreaterThan(220);
    expect(variableNodes(next)[0].position.x).toBe(binding.x + 250 + 240);
  });
});

describe("rearrange", () => {
  const STYLE = "binding:document:/guides/style";
  const LOOSE = "binding:document:/guides/loose";
  const placed = fromDefinition({
    entry: "a",
    states: [
      { state: "a", handler: { kind: "agent", agent: "x" } },
      { state: "b", handler: { kind: "agent", agent: "y", input_template: "{{document:/guides/style}} ${var.tone}" } },
      { state: "done", handler: { kind: "terminal" } },
    ],
    transitions: [
      { from: "a", to: "b", on: "success" },
      { from: "b", to: "done", on: "success" },
    ],
    layout: {
      nodes: { a: { x: 0, y: 0 }, [STYLE]: { x: 9000, y: 9000 }, [LOOSE]: { x: 8000, y: 8000 }, "var:tone": { x: 7000, y: 7000 } },
    },
  });

  it("places the variables again, and makes the layout the operator's to save", () => {
    for (const pattern of LAYOUT_PATTERNS) {
      const next = rearrange(placed, pattern);
      expect(next.layoutDirty).toBe(true);
      expect(variableNodes(next)[0].position, pattern).toEqual(arrange(placed, pattern)["var:tone"]);
    }
  });

  it("returns a binding to its state, dragged this session or saved, and keeps one nothing reads", () => {
    const dragged = { ...placed, derivedPositions: { [STYLE]: { x: 5000, y: 5000 } } };
    for (const m of [placed, dragged]) {
      const next = rearrange(m, "circle");
      const b = next.nodes.find((n) => n.id === "b")!.position;
      const at = (id: string) => bindingNodes(next).find((v) => v.id === id);
      expect(at(STYLE)).toMatchObject({ placed: false, position: { x: b.x, y: b.y + 170 } });
      expect(at(LOOSE)).toMatchObject({ placed: true, position: { x: 8000, y: 8000 } });
      const saved = Object.keys((toDefinition(next).layout as { nodes: object }).nodes);
      expect(saved).toContain(LOOSE);
      expect(saved).not.toContain(STYLE);
    }
    // The model it came from is untouched.
    expect(bindingNodes(placed).find((v) => v.id === STYLE)!.position).toEqual({ x: 9000, y: 9000 });
  });
});

describe("edgeSides", () => {
  const at = (x: number, y: number) => edgeSides({ x: 0, y: 0 }, { x, y });

  it("faces the two nodes to each other", () => {
    expect(at(100, 10)).toEqual({ source: "right", target: "left" });
    expect(at(-100, 10)).toEqual({ source: "left", target: "right" });
    expect(at(10, 100)).toEqual({ source: "bottom", target: "top" });
    expect(at(10, -100)).toEqual({ source: "top", target: "bottom" });
  });

  it("goes sideways on a diagonal tie", () => {
    expect(at(50, 50)).toEqual({ source: "right", target: "left" });
    expect(at(-50, -50)).toEqual({ source: "left", target: "right" });
  });
});
