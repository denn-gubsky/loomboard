// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HoldBar } from "./HoldBar";
import { RunsPanel } from "./inspector/RunsPanel";
import type { WalkRunRow } from "./lib/runs";

afterEach(cleanup);

const row = (over: Partial<WalkRunRow> = {}): WalkRunRow => ({
  runId: "m1",
  agentId: "a1",
  agent: "dev",
  status: "running",
  ts: "2026-12-25T10:00:00Z",
  state: "develop",
  ...over,
});

describe("HoldBar", () => {
  it("asks a running member to stop after its turn, and can take that back before it has stopped", async () => {
    const onHold = vi.fn(async () => undefined);
    render(<HoldBar row={row()} onHold={onHold} />);
    fireEvent.click(screen.getByRole("button", { name: "Stop after this turn" }));
    await waitFor(() => expect(onHold).toHaveBeenCalledWith("m1", true));
    expect(await screen.findByText("Stops at the end of this turn.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Do not stop" }));
    await waitFor(() => expect(onHold).toHaveBeenLastCalledWith("m1", false));
    expect(await screen.findByRole("button", { name: "Stop after this turn" })).toBeTruthy();
  });

  it("says a member is stopped only when its row says so, and lets it go", async () => {
    const onHold = vi.fn(async () => undefined);
    const { rerender } = render(<HoldBar row={row()} onHold={onHold} />);
    fireEvent.click(screen.getByRole("button", { name: "Stop after this turn" }));
    await screen.findByText("Stops at the end of this turn.");
    expect(screen.queryByText(/Stopped; the walk waits/)).toBeNull();
    rerender(<HoldBar row={row({ awaited: "input", ts: "2026-12-25T10:00:05Z" })} onHold={onHold} />);
    expect(screen.getByText(/Stopped; the walk waits/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Let it go" }));
    await waitFor(() => expect(onHold).toHaveBeenLastCalledWith("m1", false));
  });

  it("offers to let go a member found already stopped", () => {
    render(<HoldBar row={row({ awaited: "input" })} onHold={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Let it go" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Stop after this turn" })).toBeNull();
  });

  it("offers nothing for a finished run or one held for a verdict", () => {
    const { container, rerender } = render(<HoldBar row={row({ status: "completed" })} onHold={vi.fn()} />);
    expect(container.firstChild).toBeNull();
    rerender(<HoldBar row={row({ awaited: "review" })} onHold={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it("shows a refusal and leaves the member as it was", async () => {
    const onHold = vi.fn(async () => Promise.reject(new Error("400 a team member cannot be parked")));
    render(<HoldBar row={row()} onHold={onHold} />);
    fireEvent.click(screen.getByRole("button", { name: "Stop after this turn" }));
    expect(await screen.findByText("Not done: 400 a team member cannot be parked")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stop after this turn" })).toBeTruthy();
  });
});

describe("RunsPanel: stopping a member", () => {
  it("offers it on the state's own runs, not on their sub-agents, and only when the host can do it", () => {
    const rows = [row()];
    const sub = row({ runId: "s1", agent: "helper", parentRunId: "m1" });
    const { rerender } = render(<RunsPanel rows={rows} childrenOf={(id) => (id === "m1" ? [sub] : [])} holdRun={vi.fn()} />);
    expect(screen.getByTestId("hold-m1")).toBeTruthy();
    expect(screen.queryByTestId("hold-s1")).toBeNull();
    rerender(<RunsPanel rows={rows} childrenOf={() => []} />);
    expect(screen.queryByTestId("hold-m1")).toBeNull();
  });
});
