// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkflowCanvas } from "./WorkflowCanvas";
import type { WalkRunRow } from "./lib/runs";
import type { RunDetail, TeamDefDetail, WorkflowCanvasProps, WorkflowDataLayer } from "./types";

// The run trace under the graph.

// Ours, not jsdom's: Node 25 and later has a localStorage of its own, which is
// undefined without a file and hides jsdom's.
let stored: Map<string, string>;
beforeEach(() => {
  stored = new Map();
  vi.stubGlobal("localStorage", { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const active: TeamDefDetail = {
  def_id: "d1",
  name: "desk",
  version: 1,
  definition: {
    entry: "draft",
    states: [
      { state: "draft", handler: { kind: "agent", agent: "writer" } },
      { state: "review", handler: { kind: "agent", agent: "critic" } },
      { state: "done", handler: { kind: "terminal" } },
    ],
    transitions: [
      { from: "draft", to: "review", on: "success" },
      { from: "review", to: "done", on: "success" },
    ],
  },
};

const at = (s: number) => new Date(Date.UTC(2026, 11, 24, 10, 0, s)).toISOString();
const walk = (o: Partial<WalkRunRow> = {}): WalkRunRow => ({ runId: "r_walk", agentId: "a", agent: "team:desk", status: "running", ts: at(0), startedAt: at(0), ...o });
const member = (runId: string, state: string, o: Partial<WalkRunRow> = {}) => walk({ runId, agent: "writer", state, parentRunId: "r_walk", ...o });
const finished = (runId: string, state = "draft") => member(runId, state, { status: "completed", ts: at(9) });

async function open(o: Partial<WorkflowDataLayer> = {}, props: Partial<WorkflowCanvasProps> = {}) {
  let push: (rows: WalkRunRow[]) => void = () => undefined;
  const readRun = vi.fn(async (runId: string): Promise<RunDetail> => ({ runId, status: "completed", finalText: `answer of ${runId}`, inputTokens: 10, outputTokens: 2 }));
  const l: WorkflowDataLayer = {
    listTeams: async () => [{ name: "desk", active_def_id: "d1" }],
    getActiveTeamDef: async () => active,
    getTeamDef: async () => active,
    createTeam: async () => ({ def_id: "dx", name: "desk", version: 1 }),
    forkTeam: async () => ({ def_id: "d2", name: "desk", version: 2 }),
    runTeamDetached: async () => ({ run_id: "r_walk", status: "running" }),
    watchWalk: (_id, onRows) => {
      push = onRows;
      onRows([walk()]);
      return () => undefined;
    },
    readRun,
    ...o,
  };
  render(<WorkflowCanvas dataLayer={l} teamName="desk" {...props} />);
  await screen.findByTestId("node-draft");
  return { readRun, emit: (...rows: WalkRunRow[]) => act(() => push(rows)) };
}
async function start() {
  fireEvent.click(screen.getByRole("button", { name: "Run" }));
  await screen.findByTestId("trace-panel");
}
const toggle = () => screen.getByRole("button", { name: "Run trace" });
/** The runs asked for, without the walk's own (its result is read elsewhere). */
const asked = (f: { mock: { calls: [string][] } }) => f.mock.calls.map((c) => c[0]).filter((id) => id !== "r_walk");

describe("WorkflowCanvas: the run trace", () => {
  it("appears with a walk, stays when it has ended, and goes with Back to Edit", async () => {
    const { emit } = await open();
    expect(screen.queryByTestId("trace-panel")).toBeNull();
    await start();
    emit(finished("m1"), walk({ status: "completed", ts: at(10) }));
    expect(screen.getByTestId("trace-run-m1")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Back to Edit" }));
    await waitFor(() => expect(screen.queryByTestId("trace-panel")).toBeNull());
  });

  it("is under the graph in Split too, and not in the JSON view", async () => {
    await open();
    await start();
    fireEvent.click(screen.getByRole("button", { name: "JSON" }));
    await waitFor(() => expect(screen.queryByTestId("trace-panel")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Split" }));
    expect((await screen.findByTestId("trace-panel")).parentElement!.querySelector(".lb-wf-graph")).toBeTruthy();
  });

  it("selects a clicked run's state and opens that run", async () => {
    const { emit } = await open();
    await start();
    emit(finished("m1"), finished("m2"));
    fireEvent.click(screen.getByTestId("trace-run-m2"));
    await waitFor(() => expect(screen.getByTestId("node-draft").className).toContain("is-selected"));
    expect(screen.getByTestId("trace-lane-draft").className).toContain("is-selected");
    expect(await within(screen.getByTestId("run-m2")).findByText("answer of m2")).toBeTruthy();
    expect(within(screen.getByTestId("run-m1")).queryByText("answer of m1")).toBeNull();
  });

  it("shows a clicked run's conversation where the host has a chat", async () => {
    const { emit } = await open({}, { renderRunChat: (r) => <p>chat of {r.runId}</p> });
    await start();
    emit(finished("m1"), finished("m2"));
    fireEvent.click(screen.getByTestId("trace-run-m1"));
    expect(await screen.findByText("chat of m1")).toBeTruthy();
    fireEvent.click(screen.getByTestId("trace-run-m2"));
    expect(await screen.findByText("chat of m2")).toBeTruthy();
  });

  it("highlights the lane of a node selected on the graph", async () => {
    const { emit } = await open();
    await start();
    emit(finished("m1"), member("m2", "review", { ts: at(9), startedAt: at(9) }));
    fireEvent.click(screen.getByTestId("node-review"));
    await waitFor(() => expect(screen.getByTestId("trace-lane-review").className).toContain("is-selected"));
    expect(screen.getByTestId("trace-lane-draft").className).not.toContain("is-selected");
  });

  it("remembers that it was closed", async () => {
    await open();
    await start();
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle());
    expect(screen.queryByTestId("run-trace")).toBeNull();
    cleanup();
    await open();
    await start();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle());
    expect(screen.getByTestId("run-trace")).toBeTruthy();
  });
});

describe("WorkflowCanvas: the trace's tokens", () => {
  it("reads each finished run once, and never a live one", async () => {
    const { readRun, emit } = await open();
    await start();
    emit(finished("m1"), member("m2", "review"));
    expect(await screen.findByText("Tokens so far: 10 in / 2 out (1 of 2 runs)")).toBeTruthy();
    // The same row again, as a re-read listing brings it; then closed and opened.
    emit(finished("m1"));
    fireEvent.click(toggle());
    fireEvent.click(toggle());
    expect(asked(readRun)).toEqual(["m1"]);
    emit(finished("m2", "review"), walk({ status: "completed", ts: at(10) }));
    expect(await screen.findByText("Tokens: 20 in / 4 out")).toBeTruthy();
    expect(asked(readRun)).toEqual(["m1", "m2"]);
  });

  it("reads nothing while closed", async () => {
    stored.set("loomboard.workflow.trace.open", "off");
    const { readRun, emit } = await open();
    await start();
    emit(finished("m1"));
    expect(asked(readRun)).toEqual([]);
    fireEvent.click(toggle());
    await waitFor(() => expect(asked(readRun)).toEqual(["m1"]));
  });

  it("keeps at most four reads going, and passes over failures with one warning", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const settle = new Map<string, () => void>();
    const readRun = vi.fn(
      (runId: string) => new Promise<RunDetail>((ok, fail) => settle.set(runId, () => (runId < "m3" ? fail(new Error("404")) : ok({ runId, status: "completed", inputTokens: 1, outputTokens: 1 })))),
    );
    const { emit } = await open({ readRun });
    await start();
    const ids = ["m1", "m2", "m3", "m4", "m5", "m6"];
    emit(...ids.map((id) => finished(id)));
    await waitFor(() => expect(asked(readRun)).toEqual(ids.slice(0, 4)));
    await act(async () => settle.get("m1")!());
    await waitFor(() => expect(asked(readRun)).toEqual(ids.slice(0, 5)));
    await act(async () => ids.slice(1, 5).forEach((id) => settle.get(id)!()));
    await waitFor(() => expect(asked(readRun)).toEqual(ids));
    await act(async () => settle.get("m6")!());
    expect(await screen.findByText("Tokens so far: 4 in / 4 out (4 of 6 runs)")).toBeTruthy();
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("tokens"))).toHaveLength(1);
  });
});

describe("WorkflowCanvas: a working member on its node's card", () => {
  const chat = { watchRunChat: () => () => undefined, sendRunMessage: async () => undefined };
  // Its buttons are found by their text, not their role: xyflow hides a node
  // until it is measured, which jsdom never does, and a hidden button has no
  // accessible name.
  const card = () => within(screen.getByTestId("node-draft"));

  it("pauses the member and lets it go, without selecting the node", async () => {
    const holdRun = vi.fn(async () => undefined);
    const { emit } = await open({ holdRun });
    await start();
    expect(card().queryByLabelText("Pause")).toBeNull();
    emit(walk(), member("m1", "draft"));
    fireEvent.click(await card().findByLabelText("Pause"));
    await waitFor(() => expect(holdRun).toHaveBeenCalledWith("m1", true));
    expect(await card().findByLabelText("Cancel")).toBeTruthy();
    // Parked only when its row says so.
    emit(walk(), member("m1", "draft", { awaited: "input", ts: at(3) }));
    expect(await card().findByText("paused")).toBeTruthy();
    fireEvent.click(card().getByLabelText("Let it go"));
    await waitFor(() => expect(holdRun).toHaveBeenLastCalledWith("m1", false));
    expect(screen.getByTestId("node-draft").className).not.toContain("is-selected");
    // No member on a state that has none.
    expect(within(screen.getByTestId("node-review")).queryByLabelText("Pause")).toBeNull();
  });

  it("opens the member's conversation over the canvas", async () => {
    const { emit } = await open({ holdRun: async () => undefined, ...chat });
    await start();
    emit(walk(), member("m1", "draft"));
    fireEvent.click(await card().findByLabelText("Chat"));
    expect(await screen.findByRole("button", { name: "Close the conversation" })).toBeTruthy();
  });

  it("opens the host's own chat beside the graph where the host has one, with the member's controls on it", async () => {
    const holdRun = vi.fn(async () => undefined);
    const stopRunTurn = vi.fn(async () => undefined);
    // Without the canvas's own chat methods: the host's chat is enough.
    const { emit } = await open({ holdRun, stopRunTurn }, { renderRunChat: (r) => <p>chat of {r.runId}</p> });
    await start();
    emit(walk(), finished("m1"), member("m2", "draft", { ts: at(9), startedAt: at(9) }));
    fireEvent.click(await card().findByLabelText("Chat"));
    // The run that works, not the state's earlier one, and no card over the canvas.
    expect(await screen.findByText("chat of m2")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Close the conversation" })).toBeNull();
    expect(screen.getByTestId("node-draft").className).toContain("is-selected");
    const column = within(screen.getByRole("complementary", { name: /draft/ }));
    fireEvent.click(column.getByRole("button", { name: "Stop after this turn" }));
    await waitFor(() => expect(holdRun).toHaveBeenCalledWith("m2", true));
    fireEvent.click(await column.findByRole("button", { name: "Stop now" }));
    await waitFor(() => expect(stopRunTurn).toHaveBeenCalledWith("m2"));
  });

  it("offers the conversation alone where the host cannot stop a member, and nothing where it can do neither", async () => {
    const { emit } = await open(chat);
    await start();
    emit(walk(), member("m1", "draft"));
    expect(await card().findByLabelText("Chat")).toBeTruthy();
    expect(card().queryByLabelText("Pause")).toBeNull();
    cleanup();
    const bare = await open();
    await start();
    bare.emit(walk(), member("m1", "draft"));
    await screen.findByTestId("trace-run-m1");
    expect(card().queryByLabelText("Chat")).toBeNull();
  });

  it("offers nothing for a finished member, one held for a verdict, or several at once", async () => {
    const { emit } = await open({ holdRun: async () => undefined, ...chat });
    await start();
    emit(walk(), finished("m1"), member("m2", "review", { awaited: "review" }));
    await screen.findByTestId("trace-run-m1");
    expect(screen.queryByLabelText("Pause")).toBeNull();
    emit(walk(), member("m3", "draft"), member("m4", "draft"));
    await screen.findByTestId("trace-run-m4");
    expect(card().queryByLabelText("Pause")).toBeNull();
  });
});
