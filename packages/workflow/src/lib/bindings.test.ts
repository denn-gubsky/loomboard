import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  BINDING_CLEARANCE,
  BINDING_DROP,
  bindingNodeId,
  bindingNodes,
  bindingFindings,
  bindingUses,
  documentDelivery,
  scanBindings,
  type Binding,
} from "./bindings";
import { LAYOUT_PATTERNS, rearrange } from "./layouts";
import { crosses, loopBoxes, straightRuns } from "./routes";
import { fromDefinition, toDefinition } from "./model";

// The TypeScript half of the shared scan cases. The Go half runs the same file
// through loomcycle's combinedPlaceholderRe (see the fixture header) — a scan
// that disagreed with the runtime would draw bindings the agent is never sent.
const CASES: { name: string; text: string; bindings: Binding[] }[] = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../testdata/binding-cases.json", import.meta.url)), "utf8"),
).cases;

describe("scanBindings — shared cases, also run through the Go regex", () => {
  it("finds the fixture file", () => expect(CASES.length).toBeGreaterThan(10));
  for (const c of CASES) {
    it(c.name, () => expect(scanBindings(c.text)).toEqual(c.bindings));
  }
});

const team = (handlers: Record<string, Record<string, unknown>>) =>
  fromDefinition({
    entry: Object.keys(handlers)[0],
    states: Object.entries(handlers).map(([state, handler]) => ({ state, handler })),
    transitions: [],
    layout: { nodes: Object.fromEntries(Object.keys(handlers).map((s, i) => [s, { x: i * 300, y: 0 }])) },
  });

describe("bindingUses — which prompts name what", () => {
  it("reads system_prompt and input_template on agent kinds, prompt.system / prompt.input on a Starter", () => {
    const m = team({
      a: { kind: "agent", agent: "x", system_prompt: "{{document:/specs/a}}", input_template: "{{memory:key:k}}" },
      s: {
        kind: "starter",
        source: { channel: "c" },
        fanout: { agent: "y", max: 2 },
        prompt: { system: "{{memory:ontology}}", input: "{{document:/specs/b#Risks}}" },
      },
    });
    expect(bindingUses(m).map((u) => `${u.state}.${u.field}:${u.kind}:${u.ref}`)).toEqual([
      "a.system_prompt:document:/specs/a",
      "a.input_template:memory:key:k",
      "s.prompt.system:memory:ontology",
      "s.prompt.input:document:/specs/b#Risks",
    ]);
  });

  it("reads no prompt on kinds that run no agent, nor on an opaque kind", () => {
    const m = team({
      v: { kind: "vars", set: { x: "1" }, system_prompt: "{{document:/nope}}" },
      o: { kind: "from-a-newer-runtime", system_prompt: "{{document:/nope}}" },
    });
    expect(bindingUses(m)).toEqual([]);
  });
});

describe("bindingNodes", () => {
  const m = team({
    a: { kind: "agent", agent: "x", system_prompt: "{{document:/specs/a}} {{memory:core_block}}" },
    b: { kind: "agent", agent: "y", system_prompt: "{{document:/specs/a}}" },
  });
  const views = bindingNodes(m);
  const doc = views.find((v) => v.kind === "document")!;
  const mem = views.find((v) => v.kind === "memory")!;

  it("draws a binding two states read ONCE, with both readers", () => {
    expect(views.filter((v) => v.kind === "document")).toHaveLength(1);
    expect(doc.readers.map((r) => r.state)).toEqual(["a", "b"]);
  });

  it("flags a memory section this runtime does not know — it renders empty", () => {
    expect(mem.unknownVariant).toBe(true);
    const known = bindingNodes(team({ a: { kind: "agent", agent: "x", system_prompt: "{{memory:user_info}}" } }));
    expect(known[0].unknownVariant).toBe(false);
  });

  it("does not call a key/search sub-form an unknown variant", () => {
    const sub = bindingNodes(team({ a: { kind: "agent", agent: "x", system_prompt: "{{memory:key:notes}}" } }));
    expect(sub[0].unknownVariant).toBeUndefined();
  });

  it("places an unplaced binding below the states it feeds, clear of the others", () => {
    expect(doc.position.y).toBe(BINDING_DROP);
    expect(Math.abs(doc.position.x - mem.position.x)).toBeGreaterThanOrEqual(BINDING_CLEARANCE.x);
  });

  it("marks a ref whose value is decided per run", () => {
    const t = bindingNodes(team({ a: { kind: "agent", agent: "x", system_prompt: "{{document:/pr/${var.n}}}" } }));
    expect(t[0].templated).toBe(true);
    expect(doc.templated).toBe(false);
  });

  it("keeps a dragged binding's position through a save", () => {
    const moved = { ...m, layoutDirty: true, derivedPositions: { [doc.id]: { x: 12.4, y: 300.6 } } };
    const out = toDefinition(moved) as { layout: { nodes: Record<string, unknown> } };
    expect(out.layout.nodes[doc.id]).toEqual({ x: 12, y: 301 });
    expect(bindingNodes(fromDefinition(out)).find((v) => v.id === doc.id)!.placed).toBe(true);
  });

  it("ids a binding by kind and ref", () => {
    expect(bindingNodeId({ kind: "document", ref: "/specs/a" })).toBe("binding:document:/specs/a");
  });
});

describe("bindingNodes — the default place", () => {
  /** Agent states at the given places; "a" reads `refs`. */
  const at = (
    nodes: Record<string, { x: number; y: number }>,
    refs = ["/d"],
    transitions: { from: string; to: string; on: string }[] = [],
  ) =>
    bindingNodes(
      fromDefinition({
        entry: "a",
        states: Object.keys(nodes).map((state) => ({
          state,
          handler: { kind: "agent", agent: "x", ...(state === "a" ? { system_prompt: refs.map((r) => `{{document:${r}}}`).join(" ") } : {}) },
        })),
        transitions,
        layout: { nodes },
      }),
    ).map((v) => v.position);
  const a = { x: 0, y: 0 };

  it("is below in a row, and several step to the right there", () => {
    const row = { a, b: { x: 340, y: 0 }, c: { x: 680, y: 0 } };
    expect(at(row)).toEqual([{ x: 0, y: 170 }]);
    expect(at(row, ["/d", "/e"])).toEqual([{ x: 0, y: 170 }, { x: 250, y: 170 }]);
  });

  it("ends on a saved position too large for a step to change it", () => {
    // 2^60 + 250 === 2^60 as a float: a place that is taken stays taken however
    // far it steps, and an unbounded search would hang the canvas for everyone
    // who opens the team. Positions are whatever was saved in the definition.
    const far = 2 ** 60;
    const pushback = (from: string, to: string) => ({ from, to, on: "pushback:redo" });
    const teams: Record<string, { x: number; y: number }>[] = [
      { a: { x: far, y: far }, b: { x: far, y: far }, c: { x: far, y: far } },
      { a: { x: far, y: 0 }, b: { x: far, y: 190 }, c: { x: far, y: 380 }, d: { x: far, y: 570 } },
      { a: { x: 0, y: far }, b: { x: 340, y: far }, c: { x: 680, y: far }, d: { x: 1020, y: far } },
    ];
    for (const nodes of teams) {
      const names = Object.keys(nodes);
      const returns = names.slice(1).flatMap((n) => [pushback(n, "a"), pushback(n, names[1])]);
      expect(at(nodes, ["/d", "/e", "/f"], returns)).toHaveLength(3);
    }
  });

  it("is beside in a column: right, then left", () => {
    const column = { a, b: { x: 0, y: 190 } };
    expect(at(column)).toEqual([{ x: 300, y: 0 }]);
    expect(at(column, ["/d", "/e"])).toEqual([{ x: 300, y: 0 }, { x: -330, y: 0 }]);
  });

  it("is above with states on the other three sides, and past them with one on each", () => {
    const three = { a, below: { x: 0, y: 190 }, right: { x: 340, y: 0 }, left: { x: -340, y: 0 } };
    expect(at(three)).toEqual([{ x: 0, y: -170 }]);
    expect(at({ ...three, above: { x: 0, y: -190 } })).toEqual([{ x: 250, y: 170 }]);
  });

  it("keeps off a transition that runs where it would stand", () => {
    // As on a circle: the next state is below, further than a binding is high.
    const ring = { a, b: { x: 0, y: 380 } };
    expect(at(ring)).toEqual([{ x: 0, y: 170 }]);
    expect(at(ring, ["/d"], [{ from: "a", to: "b", on: "success" }])).toEqual([{ x: 300, y: 0 }]);
  });

  it("stands outside every return beside a column, and its label", () => {
    const column = { a, b: { x: 0, y: 190 }, c: { x: 0, y: 380 }, d: { x: 0, y: 570 } };
    const back = (from: string, on: string) => ({ from, to: "a", on: `pushback:${on}` });
    // Its run, its label a little further, and the margin: from the side of a
    // state as wide as a long name makes it.
    const x = (run: number, letters: number) => 220 + 26 + run + 8 + Math.ceil(letters * 5.5) + 12;
    expect(at(column, ["/d"], [back("b", "an early look")])).toEqual([{ x: x(30, 13), y: 0 }]);
    expect(at(column, ["/d"], [back("b", "x"), back("c", "y"), back("d", "far")])).toEqual([{ x: x(90, 3), y: 0 }]);
  });

  it("stands below every return under a row", () => {
    const row = Object.fromEntries(["a", "b", "c", "d", "e"].map((id, i) => [id, { x: i * 340, y: 0 }]));
    const back = ["b", "c", "d", "e"].map((from) => ({ from, to: "a", on: "pushback:x" }));
    // Three end above the usual place; the fourth does not.
    expect(at(row, ["/d"], back.slice(0, 3))[0].y).toBe(170);
    expect(at(row, ["/d"], back)[0].y).toBeGreaterThan(170 + 12);
  });

  it("stands on no transition and no loop in any arrangement", () => {
    const ids = ["plan", "code", "test", "review", "ship", "done"];
    const m = fromDefinition({
      entry: "plan",
      states: ids.map((state) => ({
        state,
        handler: { kind: "agent", agent: "x", ...(state === "code" ? { system_prompt: "{{document:/guides/style}}" } : {}) },
      })),
      transitions: [
        ...ids.slice(1).map((to, i) => ({ from: ids[i], to, on: "success" })),
        { from: "test", to: "code", on: "pushback:fix" },
        { from: "review", to: "plan", on: "pushback:redo" },
        { from: "ship", to: "code", on: "pushback:security findings left" },
      ],
    });
    for (const [pattern, options] of [
      ...LAYOUT_PATTERNS.map((p) => [p, {}] as const),
      ["polygon", { sides: 4 }] as const,
    ]) {
      const next = rearrange(m, pattern, options);
      const { x, y } = bindingNodes(next)[0].position;
      const box = { left: x, top: y, right: x + 250, bottom: y + 100 };
      for (const [from, to] of straightRuns(next)) expect(crosses(from, to, box), pattern).toBe(false);
      for (const l of loopBoxes(next)) {
        expect(l.left < box.right && l.right > box.left && l.top < box.bottom && l.bottom > box.top, pattern).toBe(false);
      }
    }
  });

  it("covers no state and no other binding in any arrangement", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    const m = fromDefinition({
      entry: "a",
      states: ids.map((state) => ({ state, handler: { kind: "agent", agent: "x", system_prompt: `{{document:/${state}}} {{memory:key:${state}}}` } })),
      transitions: ids.slice(1).map((to, i) => ({ from: ids[i], to, on: "success" })),
    });
    for (const [pattern, options] of [
      ...LAYOUT_PATTERNS.map((p) => [p, {}] as const),
      ["polygon", { sides: 3 }] as const,
      ["polygon", { sides: 4 }] as const,
    ]) {
      const next = rearrange(m, pattern, options);
      const views = bindingNodes(next);
      expect(views).toHaveLength(12);
      views.forEach((v, i) => {
        for (const n of next.nodes) {
          const dx = v.position.x - n.position.x;
          const dy = v.position.y - n.position.y;
          expect(dx < 220 && dx > -250 && dy < 110 && dy > -100, `${pattern}: ${v.ref} on ${n.id}`).toBe(false);
        }
        for (const w of views.slice(i + 1)) {
          const apart = Math.abs(v.position.x - w.position.x) >= 250 || Math.abs(v.position.y - w.position.y) >= 100;
          expect(apart, `${pattern}: ${v.ref} on ${w.ref}`).toBe(true);
        }
      });
    }
  });
});

describe("documentDelivery (RFC CY Amendment B)", () => {
  it("a whole document by path DIRECTS the agent to read it; a section or an id is inlined", () => {
    expect(documentDelivery("/specs/launch")).toBe("directive");
    expect(documentDelivery("/specs/launch#Risks")).toBe("inlined");
    expect(documentDelivery("5673df64fadb15c431c0eff2e78b5542")).toBe("inlined");
  });
});

describe("bindingNodes — readers", () => {
  it("lists a field once however many times it names the same binding", () => {
    const m = team({ a: { kind: "agent", agent: "x", system_prompt: "{{document:/d}} again {{document:/d}}" } });
    expect(bindingNodes(m)[0].readers).toEqual([{ state: "a", field: "system_prompt" }]);
  });
});

describe("bindingFindings", () => {
  it("flags an unknown section on the node that names it", () => {
    const f = bindingFindings(team({ a: { kind: "agent", agent: "x", system_prompt: "{{memory:core_block}}" } }));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ level: "info", nodeId: "a" });
  });

  it("says nothing about a known section, or a key / search sub-form", () => {
    const m = team({
      a: { kind: "agent", agent: "x", system_prompt: "{{memory:user_info}} {{memory:key:k}} {{memory:search:q}}" },
    });
    expect(bindingFindings(m)).toEqual([]);
  });
});
