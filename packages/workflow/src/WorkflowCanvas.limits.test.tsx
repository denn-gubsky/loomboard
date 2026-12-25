// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkflowCanvas } from "./WorkflowCanvas";
import type { TeamDefDetail, WalkCounts, WorkflowDataLayer } from "./types";

// Loop limits on a walk (loomcycle 1.192): other numbers for one start, and
// where the walk's loops stand while it runs.

afterEach(cleanup);

const definition = {
  entry: "develop",
  states: [
    { state: "develop", handler: { kind: "agent", agent: "dev" }, max_iterations: 6 },
    { state: "review", handler: { kind: "agent", agent: "reviewer" } },
    { state: "done", handler: { kind: "terminal" } },
  ],
  transitions: [
    { from: "develop", to: "review", on: "success" },
    { from: "review", to: "develop", on: "pushback:rework", max_takes: 3 },
    { from: "review", to: "done", on: "success" },
  ],
};

function layer(counts: WalkCounts | null = null) {
  const active: TeamDefDetail = { def_id: "d1", name: "dev-team", version: 1, definition };
  const run = vi.fn(async (_t: Parameters<NonNullable<WorkflowDataLayer["runTeamDetached"]>>[0]) => ({ run_id: "r_walk", status: "running" }));
  const readWalkCounts = vi.fn(async () => counts);
  const l: WorkflowDataLayer = {
    listTeams: async () => [{ name: "dev-team", active_def_id: "d1" }],
    getActiveTeamDef: async () => active,
    getTeamDef: async () => active,
    createTeam: async () => ({ def_id: "dx", name: "dev-team", version: 1 }),
    forkTeam: async () => ({ def_id: "d2", name: "dev-team", version: 2 }),
    runTeamDetached: run,
    readWalkCounts,
    watchWalk: (walkRunId, onRows) => {
      onRows([
        { runId: walkRunId, agentId: "a_walk", agent: "team:dev-team", status: "running", ts: "2026-12-25T10:00:00Z" },
        { runId: "r_m1", agentId: "a_m1", agent: "dev", status: "running", ts: "2026-12-25T10:00:01Z", state: "develop", stateVisit: 3, parentRunId: walkRunId },
      ]);
      return () => undefined;
    },
  };
  return { l, run, readWalkCounts };
}

async function openStart() {
  const run = (await screen.findByRole("button", { name: "Run" })) as HTMLButtonElement;
  await waitFor(() => expect(run.disabled).toBe(false));
  fireEvent.click(run);
  return screen.findByRole("dialog", { name: "Start the team" });
}

describe("WorkflowCanvas: loop limits for one walk", () => {
  it("offers the team's numbers at the start and sends only the changed ones", async () => {
    const { l, run } = layer();
    render(<WorkflowCanvas dataLayer={l} teamName="dev-team" />);
    const dialog = await openStart();
    expect((within(dialog).getByLabelText("Entries into develop") as HTMLInputElement).placeholder).toBe("6");
    fireEvent.change(within(dialog).getByLabelText("review → develop · pushback:rework"), { target: { value: "1" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Start" }));
    await waitFor(() => expect(run).toHaveBeenCalled());
    expect(run.mock.calls[0][0].limits).toEqual({ transitions: [{ from: "review", on: "pushback:rework", max_takes: 1 }] });
  });

  it("sends no limits when none was changed, and does not start with a number the runtime would refuse", async () => {
    const { l, run } = layer();
    render(<WorkflowCanvas dataLayer={l} teamName="dev-team" />);
    const dialog = await openStart();
    fireEvent.change(within(dialog).getByLabelText("Entries into develop"), { target: { value: "0" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Start" }));
    expect(within(dialog).getByText("a whole number from 1 to 1000")).toBeTruthy();
    expect(run).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText(/^Entries into develop/), { target: { value: "" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Start" }));
    await waitFor(() => expect(run).toHaveBeenCalled());
    expect("limits" in run.mock.calls[0][0]).toBe(false);
  });

  it("shows which round the walk is on", async () => {
    const { l, readWalkCounts } = layer({
      state: "develop",
      iteration: 2,
      iterationLimit: 6,
      takes: [{ from: "review", on: "pushback:rework", to: "develop", taken: 1, max: 3 }],
    });
    render(<WorkflowCanvas dataLayer={l} teamName="dev-team" />);
    const dialog = await openStart();
    fireEvent.click(within(dialog).getByRole("button", { name: "Start" }));
    await waitFor(() => expect(readWalkCounts).toHaveBeenCalledWith("r_walk"), { timeout: 3000 });
    await waitFor(() => expect(screen.getByTestId("current-develop").textContent).toContain("round 2 of 6"));
  });
});
