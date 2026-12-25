// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { InterruptRow } from "@loomcycle/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RunTile } from "../../lib/runStates";
import { parseTeamGraph } from "../../lib/teamGraph";
import type { ChunkRow } from "@loomboard/workflow/loomcycle";
import WorkflowBoard from "./WorkflowBoard";

// @loomboard/board has its own tests; these cover what the app binds to it:
// the team graph's columns and transitions, and the runs on a card.

const graph = parseTeamGraph({
  states: [
    { state: "plan", handler: { kind: "agent", agent: "planner" } },
    { state: "build", handler: { kind: "agent", agent: "coder" } },
    { state: "done", handler: { kind: "terminal" } },
  ],
  transitions: [
    { from: "plan", to: "build", on: "success" },
    { from: "build", to: "done", on: "success" },
  ],
});
const chunk = (id: string, status?: string): ChunkRow => ({
  id,
  document_id: "d",
  title: `Task ${id}`,
  position: 0,
  revision: 1,
  type: "task",
  status,
});
const run = (runId: string, agent: string): RunTile => ({ runId, agent, agentId: runId, status: "running", ts: "" });

type Data = Pick<Parameters<typeof WorkflowBoard>[0], "graph" | "tasks" | "runsByChunk" | "interrupts" | "draggingTask">;

function board(over: Partial<Data> = {}) {
  const props = {
    graph,
    tasks: [chunk("1", "plan"), chunk("2", "legacy"), chunk("3")],
    runsByChunk: new Map<string, RunTile[]>(),
    interrupts: new Map<string, InterruptRow>(),
    draggingTask: null,
    onDragStart: vi.fn(),
    onDragEnd: vi.fn(),
    onDrop: vi.fn(),
    onSelectRun: vi.fn(),
    selectedTaskId: null,
    onSelectTask: vi.fn(),
    ...over,
  };
  render(<WorkflowBoard {...props} />);
  return props;
}
const names = () => screen.getAllByRole("region").map((c) => c.getAttribute("aria-label"));
const column = (name: string) => screen.getByRole("region", { name });
const drop = (name: string, id: string) => fireEvent.drop(column(name), { dataTransfer: { getData: () => id } });

afterEach(cleanup);

describe("WorkflowBoard", () => {
  it("shows the team's states, then the statuses tasks carry, and leaves unassigned tasks out", () => {
    board();
    expect(names()).toEqual(["plan", "build", "done", "legacy"]);
    expect(screen.queryByText("Task 3")).toBeNull();
    expect(within(column("plan")).getByTitle("planner")).toBeTruthy();
  });

  it("offers one column to drop on when there are no states and no placed tasks", () => {
    const { onDrop } = board({ graph: undefined, tasks: [chunk("3")], draggingTask: chunk("3") });
    expect(names()).toEqual(["—"]);
    drop("—", "3");
    expect(onDrop.mock.calls).toEqual([["3", "—"]]);
  });

  it("drops a placed task only along the team's transitions", () => {
    const { onDrop, onDragEnd } = board({ draggingTask: chunk("1", "plan") });
    drop("done", "1");
    expect(onDrop).not.toHaveBeenCalled();
    drop("build", "1");
    expect(onDrop.mock.calls).toEqual([["1", "build"]]);
    expect(onDragEnd).toHaveBeenCalledTimes(2);
  });

  it("drops an unassigned task, or one outside the team's states, on any column", () => {
    const first = board({ draggingTask: chunk("3") });
    drop("done", "3");
    expect(first.onDrop).toHaveBeenCalledTimes(1);
    cleanup();
    const second = board({ draggingTask: chunk("2", "legacy") });
    drop("done", "2");
    expect(second.onDrop).toHaveBeenCalledTimes(1);
  });

  it("opens the chat of a run on a card, and of the run that needs an answer", () => {
    const { onSelectRun, onSelectTask } = board({
      runsByChunk: new Map([["1", [run("r1", "coder"), run("r2", "tester")]]]),
      interrupts: new Map([["r2", {} as InterruptRow]]),
    });
    fireEvent.click(screen.getByTitle("coder — working · open chat"));
    fireEvent.click(screen.getByText("needs answer"));
    expect(onSelectRun.mock.calls).toEqual([["r1"], ["r2"]]);
    expect(onSelectTask).not.toHaveBeenCalled();
  });
});
