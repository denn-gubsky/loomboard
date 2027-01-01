// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { foldedRanges } from "@codemirror/language";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkflowCanvas } from "./WorkflowCanvas";
import { locate } from "./lib/teamJson";
import type { TeamDefDetail, WorkflowDataLayer } from "./types";

// RFC DX phase 3: the JSON view and the canvas are two views of one team.
// Driven through the real CodeMirror editor, as an operator would edit.

afterEach(cleanup);

const definition = {
  entry: "write",
  states: [
    { state: "write", handler: { kind: "agent", agent: "writer" } },
    { state: "done", handler: { kind: "terminal" } },
  ],
  transitions: [{ from: "write", to: "done", on: "success" }],
};

function layer(o: Partial<WorkflowDataLayer> = {}) {
  let active: TeamDefDetail = { def_id: "d1", name: "blog", version: 1, definition };
  const forkTeam = vi.fn(async (_n: string, d: unknown) => {
    active = { def_id: `d${active.version + 1}`, name: "blog", version: active.version + 1, definition: d as TeamDefDetail["definition"] };
    return { def_id: active.def_id, name: "blog", version: active.version };
  });
  const l: WorkflowDataLayer = {
    listTeams: async () => [{ name: "blog", active_def_id: "d1" }],
    getActiveTeamDef: async () => active,
    getTeamDef: async () => active,
    createTeam: async () => ({ def_id: "dx", name: "blog", version: 1 }),
    forkTeam,
    ...o,
  };
  return { l, forkTeam };
}

async function editor(): Promise<EditorView> {
  const host = await screen.findByTestId("json-view");
  await waitFor(() => expect(host.querySelector(".cm-editor")).not.toBeNull());
  const v = EditorView.findFromDOM(host.querySelector(".cm-editor") as HTMLElement)!;
  await waitFor(() => expect(v.state.doc.length).toBeGreaterThan(0));
  return v;
}

/** Replace the whole text, as typing would: through the editor, as an edit. */
function type(v: EditorView, text: string) {
  act(() => v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text } }));
}

const json = (v: EditorView) => JSON.parse(v.state.doc.toString());

async function open(o: Partial<WorkflowDataLayer> = {}, view: "JSON" | "Split" = "Split") {
  const l = layer(o);
  render(<WorkflowCanvas dataLayer={l.l} teamName="blog" />);
  await screen.findByTestId("node-write");
  fireEvent.click(screen.getByRole("button", { name: view }));
  return { ...l, v: await editor() };
}

describe("WorkflowCanvas — the JSON view (RFC DX)", () => {
  it("shows the team as the definition it will save, positions included, with layout folded", async () => {
    const { v } = await open();
    const shown = json(v);
    expect(shown.states).toEqual(definition.states);
    expect(Object.keys(shown.layout.nodes)).toEqual(["write", "done"]);
    // Regression: the fold was taken before the text existed, so nothing folded.
    await waitFor(() => expect(foldedRanges(v.state).size).toBe(1));
    const line = v.state.doc.lineAt(foldedRanges(v.state).iter().from);
    expect(line.text).toMatch(/"layout": \{/);
  });

  it("a canvas edit shows in the JSON, and a JSON edit shows on the canvas", async () => {
    const { v } = await open();
    // Canvas → JSON: place an agent from the palette.
    fireEvent.click(screen.getByRole("button", { name: "Agent" }));
    await waitFor(() => expect(json(v).states.map((s: { state: string }) => s.state)).toContain("agent-1"));
    // JSON → canvas: rename the writer's agent.
    const t = JSON.parse(v.state.doc.toString());
    t.states[0].handler.agent = "marketing/writer";
    type(v, JSON.stringify(t, null, 2));
    await waitFor(() => expect(screen.getByTestId("node-write").textContent).toContain("marketing/writer"));
  });

  it("keeps the text the operator typed — its formatting is not regenerated under them", async () => {
    const { v } = await open();
    const compact = JSON.stringify({ ...json(v), entry: "write" });
    type(v, compact);
    await new Promise((r) => setTimeout(r, 400));
    expect(v.state.doc.toString()).toBe(compact);
  });

  it("invalid JSON freezes the canvas: a banner naming the line, no palette, and Save off — until it is fixed", async () => {
    const { v } = await open();
    const good = v.state.doc.toString();
    type(v, good.replace('"entry": "write",', '"entry": "write"'));
    const banner = await screen.findByRole("alert");
    expect(banner.textContent).toMatch(/line 3/);
    expect(screen.queryByRole("button", { name: "Agent" })).toBeNull();
    expect((screen.getByRole("button", { name: "Save new version" }) as HTMLButtonElement).disabled).toBe(true);
    type(v, good);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.getByRole("button", { name: "Agent" })).toBeTruthy();
  });

  // The canvas does not judge them: from loomcycle 1.107 (G21) the runtime
  // refuses a key it does not know, and Check shows it at its line.
  it("an unknown kind and an unknown key typed in JSON survive a canvas edit, and are sent with the save", async () => {
    const { v, forkTeam } = await open();
    const t = json(v);
    t.x_custom = { owner: "ops" };
    t.states.splice(1, 0, { state: "ship", handler: { kind: "from-a-newer-runtime", knob: 3 } });
    t.transitions = [
      { from: "write", to: "ship", on: "success" },
      { from: "ship", to: "done", on: "success" },
    ];
    type(v, JSON.stringify(t, null, 2));
    await screen.findByTestId("node-ship");
    // A canvas edit after it.
    fireEvent.click(screen.getByText("Layout"));
    fireEvent.click(screen.getByRole("button", { name: "Line" }));
    await waitFor(() => expect((screen.getByRole("button", { name: "Save new version" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Save new version" }));
    await waitFor(() => expect(forkTeam).toHaveBeenCalled());
    const saved = forkTeam.mock.calls[0][1] as Record<string, unknown>;
    expect(saved.x_custom).toEqual({ owner: "ops" });
    expect((saved.states as { state: string; handler: unknown }[])[1]).toEqual({ state: "ship", handler: { kind: "from-a-newer-runtime", knob: 3 } });
  });

  it("a finding opens its line in the JSON", async () => {
    const { v } = await open();
    const t = json(v);
    t.states[0].handler.agent = "./ghost";
    const text = JSON.stringify(t, null, 2);
    type(v, text);
    const finding = await screen.findByRole("button", { name: /names a local agent the team does not declare/ });
    fireEvent.click(finding);
    expect(v.state.selection.main.head).toBe(locate(text, ["states", 0, "handler", "agent"])!.offset);
  });

  it("is read-only while a walk is on screen", async () => {
    const { v } = await open({
      runTeamDetached: async () => ({ run_id: "r_walk", status: "running" }),
      watchWalk: () => () => undefined,
    });
    expect(v.state.readOnly).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    await waitFor(() => expect(v.state.readOnly).toBe(true));
  });

  // ---- selection sync (RFC DX phase 6) ----

  /** The state the Inspector is showing, or undefined when nothing is selected. */
  const inspected = () => (screen.queryByText("Node id")?.parentElement?.querySelector("input") as HTMLInputElement | null)?.value;
  /** Move the cursor as an operator would: a selection the editor did not place itself. */
  const cursorTo = (v: EditorView, needle: string) => {
    const at = v.state.doc.toString().indexOf(needle);
    act(() => v.dispatch({ selection: { anchor: at }, userEvent: "select.pointer" }));
    return at;
  };

  it("brings a state selected on the canvas into view in the JSON, without taking the focus", async () => {
    const { v } = await open();
    fireEvent.click(screen.getByTestId("node-done"));
    await waitFor(() => expect(inspected()).toBe("done"));
    const text = v.state.doc.toString();
    await waitFor(() => expect(v.state.selection.main.head).toBe(locate(text, ["states", 1])!.offset));
    expect(v.hasFocus).toBe(false);
    fireEvent.click(screen.getByTestId("node-write"));
    await waitFor(() => expect(v.state.selection.main.head).toBe(locate(text, ["states", 0])!.offset));
  });

  it("selects on the canvas the state the JSON cursor is in, and leaves the cursor where it was put", async () => {
    const { v } = await open();
    const at = cursorTo(v, '"kind": "terminal"');
    await waitFor(() => expect(inspected()).toBe("done"));
    // Regression guard: the selection the cursor caused must not drag the
    // cursor back to the state's first line.
    expect(v.state.selection.main.head).toBe(at);
    const at2 = cursorTo(v, '"agent": "writer"');
    await waitFor(() => expect(inspected()).toBe("write"));
    expect(v.state.selection.main.head).toBe(at2);
  });

  it("keeps the selection when the cursor is outside every state", async () => {
    const { v } = await open();
    cursorTo(v, '"agent": "writer"');
    await waitFor(() => expect(inspected()).toBe("write"));
    cursorTo(v, '"transitions"');
    cursorTo(v, '"entry"');
    expect(inspected()).toBe("write");
  });

  it("does not follow the cursor in the JSON-only view, where there is no canvas to select on", async () => {
    const { v } = await open({}, "JSON");
    cursorTo(v, '"kind": "terminal"');
    fireEvent.click(screen.getByRole("button", { name: "Split" }));
    await screen.findByTestId("node-write");
    expect(inspected()).toBeUndefined();
  });
});

describe("WorkflowCanvas — wrapping in the JSON view (RFC FW)", () => {
  // This test environment has no working localStorage; a Map stands in.
  beforeEach(() => {
    const m = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("wraps long lines by default, so an agent's escaped system prompt fits the view", async () => {
    const { v } = await open();
    expect(v.contentDOM.classList.contains("cm-lineWrapping")).toBe(true);
  });

  it("stops wrapping when Wrap is cleared, and remembers that for the next view", async () => {
    const { v } = await open();
    fireEvent.click(screen.getByRole("checkbox", { name: "Wrap" }));
    await waitFor(() => expect(v.contentDOM.classList.contains("cm-lineWrapping")).toBe(false));
    cleanup();
    const again = await open();
    expect((screen.getByRole("checkbox", { name: "Wrap" }) as HTMLInputElement).checked).toBe(false);
    expect(again.v.contentDOM.classList.contains("cm-lineWrapping")).toBe(false);
  });
});
