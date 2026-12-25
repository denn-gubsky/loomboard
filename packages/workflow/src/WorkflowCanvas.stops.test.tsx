// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkflowCanvas } from "./WorkflowCanvas";
import type { WalkRunRow } from "./lib/runs";
import type { DetachedRun, TeamDefDetail, WalkPause, WorkflowCanvasProps, WorkflowDataLayer } from "./types";

// Stops: arming them before and during a walk, answering a pause, and ruling
// on a held run.

afterEach(cleanup);

const definition = {
  entry: "wave",
  channels: { publish: ["out"], subscribe: ["inbox"] },
  states: [
    { state: "wave", handler: { kind: "starter", source: { channel: "inbox" }, fanout: { agent: "a", per: "message", max: 3 }, sink: { channel: "out" } } },
    { state: "write", handler: { kind: "agent", agent: "writer" } },
    { state: "done", handler: { kind: "terminal" } },
  ],
  transitions: [
    { from: "wave", to: "write", on: "success" },
    { from: "write", to: "done", on: "success" },
  ],
};

let clock = 0;
const row = (o: Partial<WalkRunRow> = {}): WalkRunRow => ({
  runId: "r_walk",
  agentId: "a_walk",
  agent: "team:desk",
  status: "running",
  ts: new Date(Date.UTC(2026, 11, 24, 10, 0, ++clock)).toISOString(),
  ...o,
});
const member = (o: Partial<WalkRunRow> = {}) =>
  row({ runId: "r_m", agentId: "a_m", agent: "writer", state: "write", stateVisit: 2, parentRunId: "r_walk", ...o });

type Target = Parameters<NonNullable<WorkflowDataLayer["runTeamDetached"]>>[0];

function layer(o: Partial<WorkflowDataLayer> = {}) {
  const active: TeamDefDetail = { def_id: "d1", name: "desk", version: 1, definition };
  const run = vi.fn(async (_t: Target): Promise<DetachedRun> => ({ run_id: "r_walk", status: "running" }));
  const setBreakpoints = vi.fn(async (_run: string, set: string[]) => ({ armed: [...set].sort() }));
  const forkTeam = vi.fn(async (_name: string, _definition: unknown) => ({ def_id: "d2", name: "desk", version: 2 }));
  let push: (rows: WalkRunRow[]) => void = () => undefined;
  const l: WorkflowDataLayer = {
    listTeams: async () => [{ name: "desk", active_def_id: "d1" }],
    getActiveTeamDef: async () => active,
    getTeamDef: async () => active,
    createTeam: async () => ({ def_id: "dx", name: "desk", version: 1 }),
    forkTeam,
    runTeamDetached: run,
    watchWalk: (_id, onRows) => {
      watches++;
      push = onRows;
      onRows([row()]);
      return () => undefined;
    },
    setBreakpoints,
    ...o,
  };
  return { l, run, setBreakpoints, forkTeam, emit: (...rows: WalkRunRow[]) => act(() => push(rows)) };
}

const PAUSE = "Pause before wave starts its runs";
const REVIEW_WRITE = "Hold the answers of write for review";
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
// By label, not by role: xyflow hides a node until it is measured, which
// jsdom never does, and a hidden element has no name by role.
const stop = (label: string) => screen.getByLabelText(label) as HTMLButtonElement;
const pressed = (label: string) => stop(label).getAttribute("aria-pressed");

async function open(l: WorkflowDataLayer, props: Partial<WorkflowCanvasProps> = {}) {
  render(<WorkflowCanvas dataLayer={l} teamName="desk" {...props} />);
  await screen.findByTestId("node-wave");
}
// How many times a canvas began to watch a walk.
let watches = 0;
/** Starts the walk and waits until the canvas watches it. The walk's id is on
 *  screen a moment before that: the watch begins in an effect, after the
 *  render. A row sent in between went nowhere, and the watch then began with
 *  a newer "running" row, so a pause sent by the test was never shown. */
async function start() {
  const before = watches;
  fireEvent.click(button("Run"));
  await screen.findByTestId("walk-id");
  await waitFor(() => expect(watches).toBeGreaterThan(before));
}

describe("WorkflowCanvas: arming stops", () => {
  it("shows no stop controls on a host that cannot arm a live walk", async () => {
    await open(layer({ setBreakpoints: undefined }).l);
    expect(screen.queryByLabelText(PAUSE)).toBeNull();
    expect(screen.queryByLabelText(REVIEW_WRITE)).toBeNull();
  });

  it("offers a node only the stops the runtime accepts there, in a read-only embed too", async () => {
    await open(layer().l, { mode: "readonly" });
    fireEvent.click(stop(PAUSE));
    expect(pressed(PAUSE)).toBe("true");
    expect(within(screen.getByTestId("node-write")).getAllByRole("button", { hidden: true })).toHaveLength(2);
    expect(within(screen.getByTestId("node-done")).queryByRole("button", { hidden: true })).toBeNull();
  });

  it("sends what was armed before the start, and leaves the team as it was", async () => {
    const { l, run, setBreakpoints, forkTeam } = layer();
    await open(l);
    fireEvent.click(stop(PAUSE));
    fireEvent.click(stop(REVIEW_WRITE));
    expect(screen.getByTestId("stops-count").textContent).toBe("Stops: 2");
    // Arming is not selecting: the Inspector stays on the team.
    expect(screen.getByTestId("node-wave").className).not.toContain("is-selected");
    // What a save would write is what was loaded.
    fireEvent.click(button("Save new version"));
    await waitFor(() => expect(forkTeam).toHaveBeenCalled());
    expect(JSON.stringify(forkTeam.mock.calls[0][1])).not.toMatch(/before_dispatch|:review/);
    await start();
    expect(run.mock.calls[0][0].breakpoints).toEqual(["wave:before_dispatch", "write:review"]);
    expect(setBreakpoints).not.toHaveBeenCalled();
    expect(await screen.findByText("Debugging")).toBeTruthy();
  });

  it("shows nothing of a stop in the JSON view", async () => {
    await open(layer().l);
    fireEvent.click(screen.getByText("Team file"));
    const writeText = vi.fn(async (_s: string) => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    fireEvent.click(button("Copy JSON"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    fireEvent.click(stop(PAUSE));
    fireEvent.click(button("Copy JSON"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(writeText.mock.calls[1][0]).toBe(writeText.mock.calls[0][0]);
  });

  it("starts without `breakpoints` when nothing is armed", async () => {
    const { l, run } = layer();
    await open(l);
    await start();
    expect(run.mock.calls[0][0]).not.toHaveProperty("breakpoints");
    expect(screen.getByText("Running")).toBeTruthy();
  });

  it("adopts what the walk really holds once it appears", async () => {
    const getBreakpoints = vi.fn(async () => ({ armed: ["write:review"] }));
    await open(layer({ getBreakpoints }).l);
    await start();
    await waitFor(() => expect(pressed(REVIEW_WRITE)).toBe("true"));
    expect(getBreakpoints).toHaveBeenCalledTimes(1);
    expect(getBreakpoints).toHaveBeenCalledWith("r_walk");
  });

  it("sends the whole set on a live walk, holds the toggles meanwhile, and shows the runtime's answer", async () => {
    let answer!: (v: { armed: string[] }) => void;
    const setBreakpoints = vi.fn((_run: string, _set: string[]) => new Promise<{ armed: string[] }>((r) => (answer = r)));
    await open(layer({ setBreakpoints }).l);
    fireEvent.click(stop(PAUSE));
    await start();
    fireEvent.click(stop(REVIEW_WRITE));
    expect(setBreakpoints).toHaveBeenCalledWith("r_walk", ["wave:before_dispatch", "write:review"]);
    expect(stop(PAUSE).disabled).toBe(true);
    expect(pressed(REVIEW_WRITE)).toBe("false");
    // The runtime's set, not the one that was asked for.
    await act(async () => answer({ armed: ["wave:review", "write:review"] }));
    expect(pressed(REVIEW_WRITE)).toBe("true");
    expect(pressed(PAUSE)).toBe("false");
    expect(stop(PAUSE).disabled).toBe(false);
  });

  it("shows a live refusal and keeps the set the walk still has", async () => {
    const setBreakpoints = vi.fn(async () => Promise.reject(new Error("400 invalid_breakpoint")));
    await open(layer({ setBreakpoints }).l);
    fireEvent.click(stop(PAUSE));
    await start();
    fireEvent.click(stop(REVIEW_WRITE));
    expect(await screen.findByText("The stops were not changed: 400 invalid_breakpoint")).toBeTruthy();
    expect(pressed(PAUSE)).toBe("true");
    expect(pressed(REVIEW_WRITE)).toBe("false");
    // The error is shown a render before the toggles come back on.
    await waitFor(() => expect(stop(REVIEW_WRITE).disabled).toBe(false));
  });

  it("clears every stop of a live walk with one call", async () => {
    const { l, setBreakpoints } = layer();
    await open(l);
    fireEvent.click(stop(PAUSE));
    fireEvent.click(stop(REVIEW_WRITE));
    await start();
    fireEvent.click(button("Clear all"));
    await waitFor(() => expect(screen.queryByTestId("stops-count")).toBeNull());
    expect(setBreakpoints.mock.calls).toEqual([["r_walk", []]]);
  });
});

/** The pause bar, once it is up. It appears after a read of the pause, which a
 *  slow runner can take longer over than the default second. */
const pauseBar = (timeout = 5000) => screen.findByTestId("pause-bar", undefined, { timeout });

describe("WorkflowCanvas: a paused walk", () => {
  const pauseOf = (id: string, pending: number): WalkPause => ({
    id,
    state: "wave",
    pending,
    waveSize: 3,
    prompts: Array.from({ length: pending }, (_, i) => ({ index: 3 - pending + i, agent: "a", message: `<b>task ${3 - pending + i}</b>` })),
  });
  async function park(o: Partial<WorkflowDataLayer> = {}) {
    let current: WalkPause | null = pauseOf("i1", 3);
    const answerPause = vi.fn(async (_run: string, _id: string, _a: unknown) => undefined);
    const readPause = vi.fn(async () => current);
    const made = layer({ readPause, answerPause, ...o });
    await open(made.l);
    fireEvent.click(stop(PAUSE));
    await start();
    made.emit(row({ awaited: "interrupted" }));
    return { ...made, answerPause, readPause, setPause: (p: WalkPause | null) => (current = p) };
  }

  it("names the node and what waits, with the prompts as plain text", async () => {
    await park();
    const bar = await pauseBar();
    expect(within(bar).getByText("Paused before wave starts its runs. Waiting: 3 of 3.")).toBeTruthy();
    expect(within(bar).getByText("<b>task 0</b>")).toBeTruthy();
    expect(bar.querySelector("b")).toBeNull();
  });

  it.each([
    ["Continue", { action: "continue" }],
    ["Abort", { action: "abort" }],
  ])("sends %s, and leaves the bar until the walk moves on", async (name, answer) => {
    const { answerPause, emit } = await park();
    const bar = await pauseBar();
    fireEvent.click(within(bar).getByRole("button", { name }));
    expect(await within(bar).findByText("Answer sent. Waiting for the walk…")).toBeTruthy();
    expect(answerPause).toHaveBeenCalledWith("r_walk", "i1", answer);
    expect(screen.getByText("Paused at a breakpoint")).toBeTruthy();
    emit(row());
    await waitFor(() => expect(screen.queryByTestId("pause-bar")).toBeNull());
  });

  it("releases some, at most what waits, and shows the next pause even when the stream never showed a gap", async () => {
    const { answerPause, setPause } = await park();
    const bar = await pauseBar();
    const count = within(bar).getByLabelText("How many to release");
    fireEvent.change(count, { target: { value: "99" } });
    expect(within(bar).getByRole("button", { name: "Release 3" })).toBeTruthy();
    fireEvent.change(count, { target: { value: "2" } });
    setPause(pauseOf("i2", 1));
    fireEvent.click(within(bar).getByRole("button", { name: "Release 2" }));
    expect(await screen.findByText("Paused before wave starts its runs. Waiting: 1 of 3.")).toBeTruthy();
    expect(answerPause).toHaveBeenCalledWith("r_walk", "i1", { action: "release", count: 2 });
    expect(within(screen.getByTestId("pause-bar")).getByRole("button", { name: "Release 1" })).toBeTruthy();
  });

  it("offers no staged release where the runtime takes none, and says which prompt was cut", async () => {
    const pause: WalkPause = {
      id: "i1",
      state: "write",
      pending: 1,
      waveSize: 1,
      prompts: [{ index: 0, agent: "writer", message: "long", truncated: true }],
      answers: ["continue", "abort"],
      typed: true,
    };
    await park({ readPause: vi.fn(async () => pause) });
    const bar = await pauseBar();
    expect(within(bar).getByRole("button", { name: "Continue" })).toBeTruthy();
    expect(within(bar).getByRole("button", { name: "Abort" })).toBeTruthy();
    expect(within(bar).queryByLabelText("How many to release")).toBeNull();
    expect(within(bar).queryByRole("button", { name: /^Release/ })).toBeNull();
    expect(within(bar).getByText("#1 · writer · cut short")).toBeTruthy();
  });

  it("asks about a used-up limit: once more, another state, or stop", async () => {
    const pause: WalkPause = {
      id: "i1",
      state: "write",
      pending: 0,
      cap: { kind: "transition", count: 4, limit: 3, on: "pushback:rework", to: "wave", rerouteTo: ["done", "vote"] },
      answers: ["continue", "reroute", "abort"],
      typed: true,
    };
    const { answerPause } = await park({ readPause: vi.fn(async () => pause) });
    const bar = await pauseBar();
    expect(within(bar).getByText(/The transition pushback:rework from write to wave has been taken as often as allowed \(3\)/)).toBeTruthy();
    expect(within(bar).queryByRole("button", { name: /^Release/ })).toBeNull();
    expect(within(bar).getByRole("button", { name: "Once more" })).toBeTruthy();
    fireEvent.change(within(bar).getByLabelText("The state to go to instead"), { target: { value: "vote" } });
    fireEvent.click(within(bar).getByRole("button", { name: "Go there" }));
    expect(answerPause).toHaveBeenCalledWith("r_walk", "i1", { action: "reroute", state: "vote" });
  });

  it("reads again when the walk is announced as paused before its question is stored", async () => {
    let n = 0;
    const readPause = vi.fn(async () => (++n === 1 ? null : pauseOf("i1", 3)));
    await park({ readPause });
    expect(await pauseBar(8000)).toBeTruthy();
  }, 15000);

  it("shows a refused answer and keeps the bar", async () => {
    await park({ answerPause: vi.fn(async () => Promise.reject(new Error("409 already resolved"))) });
    const bar = await pauseBar();
    fireEvent.click(within(bar).getByRole("button", { name: "Continue" }));
    expect((await within(bar).findByRole("alert")).textContent).toBe("The answer was not taken: 409 already resolved");
    expect((within(bar).getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows no bar on a host that cannot answer a pause", async () => {
    await park({ answerPause: undefined });
    expect(await screen.findByText("Paused at a breakpoint")).toBeTruthy();
    expect(screen.queryByTestId("pause-bar")).toBeNull();
  });
});

describe("WorkflowCanvas: a run held for review", () => {
  async function hold(o: Partial<WorkflowDataLayer> = {}, props: Partial<WorkflowCanvasProps> = {}) {
    const reviewRun = vi.fn(async (_run: string, _v: unknown) => undefined);
    const made = layer({ reviewRun, ...o });
    await open(made.l, props);
    await start();
    made.emit(member({ awaited: "review" }));
    fireEvent.click(screen.getByTestId("node-write"));
    return { ...made, reviewRun };
  }

  it.each([
    ["Approve", { action: "approve" }],
    ["Reject", { action: "reject" }],
  ])("sends %s, and waits for the run to leave the hold", async (name, verdict) => {
    const { reviewRun, emit } = await hold();
    const bar = await screen.findByTestId("review-r_m");
    fireEvent.click(within(bar).getByRole("button", { name }));
    expect(await within(bar).findByText("Verdict sent. Waiting for the run…")).toBeTruthy();
    expect(reviewRun).toHaveBeenCalledWith("r_m", verdict);
    emit(member({ status: "completed" }));
    await waitFor(() => expect(screen.queryByTestId("review-r_m")).toBeNull());
  });

  it("sends back only with feedback", async () => {
    const { reviewRun } = await hold();
    const bar = await screen.findByTestId("review-r_m");
    const back = within(bar).getByRole("button", { name: "Send back" }) as HTMLButtonElement;
    expect(back.disabled).toBe(true);
    fireEvent.change(within(bar).getByLabelText("Feedback"), { target: { value: "   " } });
    expect(back.disabled).toBe(true);
    fireEvent.change(within(bar).getByLabelText("Feedback"), { target: { value: " shorter " } });
    fireEvent.click(back);
    await waitFor(() => expect(reviewRun).toHaveBeenCalledWith("r_m", { action: "sendBack", feedback: "shorter" }));
  });

  it("shows a refused verdict in place, and keeps the feedback", async () => {
    await hold({ reviewRun: vi.fn(async () => Promise.reject(new Error("409 not_held"))) });
    const bar = await screen.findByTestId("review-r_m");
    fireEvent.change(within(bar).getByLabelText("Feedback"), { target: { value: "shorter" } });
    fireEvent.click(within(bar).getByRole("button", { name: "Send back" }));
    expect((await within(bar).findByRole("alert")).textContent).toBe("The verdict was not taken: 409 not_held");
    expect((within(bar).getByLabelText("Feedback") as HTMLTextAreaElement).value).toBe("shorter");
  });

  it("offers the verdict above the host's conversation, where a held answer can be read", async () => {
    const { reviewRun } = await hold({}, { renderRunChat: () => <p>the conversation</p> });
    // The column mounts after the walk's rows, the selection and the host's
    // render: more than findBy's one second on a loaded CI runner.
    expect(await screen.findByText("the conversation", undefined, { timeout: 5000 })).toBeTruthy();
    fireEvent.click(within(screen.getByTestId("review-r_m")).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(reviewRun).toHaveBeenCalledWith("r_m", { action: "approve" }));
  });

  it("only shows the hold on a host that cannot rule on it", async () => {
    await hold({ reviewRun: undefined });
    expect(await screen.findByText("held for review")).toBeTruthy();
    expect(screen.queryByTestId("review-r_m")).toBeNull();
  });
});
