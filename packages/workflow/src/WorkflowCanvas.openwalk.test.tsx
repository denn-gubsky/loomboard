// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkflowCanvas } from "./WorkflowCanvas";
import { INITIAL, isLive, reduce } from "./lib/session";
import type { TeamDefDetail, WalkSummary, WalkTeam, WorkflowDataLayer } from "./types";

// A walk the canvas did not start: opened by its run id, and picked among the
// team's walks.

afterEach(cleanup);

const definition = {
  entry: "write",
  states: [
    { state: "write", handler: { kind: "agent", agent: "writer" } },
    { state: "done", handler: { kind: "terminal" } },
  ],
  transitions: [{ from: "write", to: "done", on: "success" }],
};

function layer(over: Partial<WorkflowDataLayer> = {}) {
  const active: TeamDefDetail = { def_id: "d2", name: "blog", version: 2, definition };
  const watched: string[] = [];
  const stopped: string[] = [];
  const l: WorkflowDataLayer = {
    listTeams: async () => [{ name: "blog", active_def_id: "d2" }],
    getActiveTeamDef: async () => active,
    getTeamDef: async () => active,
    createTeam: async () => ({ def_id: "dx", name: "blog", version: 1 }),
    forkTeam: async () => ({ def_id: "d3", name: "blog", version: 3 }),
    runTeamDetached: async () => ({ run_id: "w_new", status: "running" }),
    watchWalk: (id, onRows) => {
      watched.push(id);
      onRows([
        { runId: id, agentId: "a_walk", agent: "team:blog", status: id === "w_done" ? "completed" : "running", ts: "2026-12-25T10:00:00Z" },
        { runId: `${id}_m`, agentId: "a_m", agent: "writer", status: id === "w_done" ? "completed" : "running", ts: "2026-12-25T10:00:01Z", state: "write", stateVisit: 1, parentRunId: id },
      ]);
      return () => stopped.push(id);
    },
    ...over,
  };
  return { l, watched, stopped };
}

describe("session: opening a walk", () => {
  it("turns to the walk, even from a live one, and drops the stops carried over", () => {
    const live = reduce({ ...INITIAL, armed: ["write:before_dispatch"] }, { t: "start", runId: "w1", debug: true });
    const opened = reduce(live, { t: "open", runId: "w2" });
    expect(opened).toEqual({ mode: "run", phase: "running", runId: "w2", armed: [] });
    expect(isLive(opened)).toBe(true);
    expect(reduce(opened, { t: "open", runId: "w2" })).toBe(opened);
    expect(reduce(opened, { t: "ended", status: "completed" }).phase).toBe("ended");
  });
});

describe("WorkflowCanvas: a walk it did not start", () => {
  it("follows the walk the host names, and says when it is over", async () => {
    const { l, watched } = layer();
    render(<WorkflowCanvas dataLayer={l} teamName="blog" runId="w_done" />);
    await waitFor(() => expect(watched).toEqual(["w_done"]));
    expect(await screen.findByText("Finished")).toBeTruthy();
    expect(screen.getByText("w_done")).toBeTruthy();
  });

  it("turns to another walk when the host names one, and stops following the first", async () => {
    const { l, watched, stopped } = layer();
    const { rerender } = render(<WorkflowCanvas dataLayer={l} teamName="blog" runId="w1" />);
    await waitFor(() => expect(watched).toEqual(["w1"]));
    rerender(<WorkflowCanvas dataLayer={l} teamName="blog" runId="w2" />);
    await waitFor(() => expect(watched).toEqual(["w1", "w2"]));
    expect(stopped).toContain("w1");
  });

  it("offers the team's walks, and turns to the one picked without stopping anything", async () => {
    const cancelWalk = vi.fn();
    const listWalks = vi.fn(async (): Promise<WalkSummary[]> => [
      { runId: "w2", status: "running", awaited: "interrupted", startedAt: "2026-12-25T10:00:00Z" },
      { runId: "w_done", status: "completed", startedAt: "2026-12-25T09:00:00Z" },
    ]);
    const { l, watched } = layer({ listWalks, cancelWalk });
    render(<WorkflowCanvas dataLayer={l} teamName="blog" runId="w2" />);
    const pick = (await screen.findByLabelText("Walks of this team")) as HTMLSelectElement;
    expect(listWalks).toHaveBeenCalledWith("blog");
    await waitFor(() => expect(pick.value).toBe("w2"));
    expect([...pick.options].map((o) => o.textContent)).toEqual([
      expect.stringMatching(/^waiting for you · .* · w2$/),
      expect.stringMatching(/^completed · .* · w_done$/),
    ]);
    fireEvent.change(pick, { target: { value: "w_done" } });
    await waitFor(() => expect(watched).toEqual(["w2", "w_done"]));
    expect(cancelWalk).not.toHaveBeenCalled();
  });

  it("offers no walks where the host cannot list them", async () => {
    const { l, watched } = layer();
    render(<WorkflowCanvas dataLayer={l} teamName="blog" runId="w1" />);
    await waitFor(() => expect(watched).toEqual(["w1"]));
    expect(screen.queryByLabelText("Walks of this team")).toBeNull();
  });

  it("says when the walk runs another version than the graph on screen", async () => {
    const readWalkTeam = vi.fn(async (id: string): Promise<WalkTeam | null> => (id === "w_old" ? { name: "blog", defId: "d1", version: 1 } : { name: "blog", defId: "d2", version: 2 }));
    const { l } = layer({ readWalkTeam });
    const { rerender } = render(<WorkflowCanvas dataLayer={l} teamName="blog" runId="w_old" />);
    expect(await screen.findByText(/This walk runs version 1 of the team/)).toBeTruthy();
    rerender(<WorkflowCanvas dataLayer={l} teamName="blog" runId="w_now" />);
    await waitFor(() => expect(screen.queryByText(/This walk runs version/)).toBeNull());
  });

  it("only watches a live walk when it is read-only: no stop, no stops, no answer to a pause", async () => {
    const cancelWalk = vi.fn(async () => ({ stopped: true }));
    const setBreakpoints = vi.fn(async () => ({ armed: [] }));
    const answerPause = vi.fn(async () => undefined);
    const { l, watched } = layer({
      cancelWalk,
      setBreakpoints,
      getBreakpoints: async () => ({ armed: ["write:before_dispatch"] }),
      readPause: async () => ({ id: "p1", state: "write", pending: 1, prompts: [] }) as never,
      answerPause,
      listWalks: async () => [{ runId: "w1", status: "running" }],
      watchWalk: (id, onRows) => {
        watched.push(id);
        onRows([{ runId: id, agentId: "a_walk", agent: "team:blog", status: "running", ts: "2026-12-25T10:00:00Z", awaited: "interrupted" }]);
        return () => undefined;
      },
    });
    render(<WorkflowCanvas dataLayer={l} teamName="blog" runId="w1" mode="readonly" />);
    await waitFor(() => expect(watched).toEqual(["w1"]));
    expect(await screen.findByText("Paused at a breakpoint")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Abort" })).toBeNull();
    expect(screen.queryByTestId("stops-count")).toBeNull();
    expect(screen.queryByLabelText("Walks of this team")).toBeNull();
    expect(document.querySelector(".lb-wf-pause")).toBeNull();
    expect(document.querySelector(".lb-wf-stop")).toBeNull();
    expect(cancelWalk).not.toHaveBeenCalled();
    expect(setBreakpoints).not.toHaveBeenCalled();
    expect(answerPause).not.toHaveBeenCalled();
  });
});
