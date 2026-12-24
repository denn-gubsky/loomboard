// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkflowLocaleProvider } from "./i18n";
import { emptyWalk, foldWalk, type WalkRunRow } from "./lib/runs";
import { RunTrace } from "./RunTrace";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const T0 = Date.UTC(2026, 11, 24, 10, 0, 0);
const at = (s: number) => new Date(T0 + s * 1000).toISOString();
const row = (o: Partial<WalkRunRow> & { runId: string }): WalkRunRow => ({ agentId: "a", agent: "writer", status: "running", ts: at(0), startedAt: at(0), ...o });
const walk = (o: Partial<WalkRunRow> = {}) => row({ runId: "r_walk", agent: "team:desk", ...o });
const fold = (...rows: WalkRunRow[]) => foldWalk(emptyWalk("r_walk"), rows);

const ended = fold(
  walk({ status: "completed", ts: at(100) }),
  row({ runId: "d1", state: "draft", status: "completed", ts: at(20) }),
  row({ runId: "v1", state: "review", status: "rejected", startedAt: at(20), ts: at(28) }),
  row({ runId: "v2", state: "review", agent: "<b>critic</b>", status: "completed", startedAt: at(28), ts: at(100) }),
  row({ runId: "sub", parentRunId: "v2" }),
);
const bar = (name: string) => screen.getByRole("button", { name });

describe("RunTrace", () => {
  it("names every bar by its state, run, phase and duration", () => {
    render(<RunTrace view={ended} />);
    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
      "draft, run 1: completed, 20 s",
      "review, run 1: rejected, 8 s",
      "review, run 2: completed, 1 m 12 s",
    ]);
    const style = bar("review, run 2: completed, 1 m 12 s").style;
    expect([style.getPropertyValue("--lb-wf-trace-at"), style.getPropertyValue("--lb-wf-trace-long")]).toEqual(["28%", "72%"]);
  });

  it("tells the agent, tokens and sub-agents in the title, as text", () => {
    render(<RunTrace view={ended} usage={new Map([["v2", { inputTokens: 7, outputTokens: 3 }]])} />);
    const lines = bar("review, run 2: completed, 1 m 12 s").title.split("\n");
    expect(lines).toEqual(expect.arrayContaining(["<b>critic</b>", "1 m 12 s", "7 in / 3 out", "1 sub-agent"]));
    expect(document.querySelector("b")).toBeNull();
  });

  it("reports a picked run with its state", () => {
    const onSelect = vi.fn();
    render(<RunTrace view={ended} onSelect={onSelect} />);
    fireEvent.click(bar("review, run 1: rejected, 8 s"));
    expect(onSelect.mock.calls).toEqual([["review", "v1"]]);
  });

  it("highlights the selected state's lane alone", () => {
    render(<RunTrace view={ended} selectedState="review" />);
    expect(screen.getByRole("group", { name: "review" }).getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("group", { name: "draft" }).hasAttribute("aria-current")).toBe(false);
  });

  it("sums the walk up, and calls the tokens a total only when every run's are known", () => {
    const usage = new Map([["d1", { inputTokens: 10, outputTokens: 1 }], ["v1", { inputTokens: 20, outputTokens: 2 }]]);
    const { rerender } = render(<RunTrace view={ended} usage={usage} />);
    const summary = screen.getByTestId("trace-summary");
    expect(within(summary).getByText("1 m 40 s")).toBeTruthy();
    expect(within(summary).getByText("2/3 done · 1 rejected")).toBeTruthy();
    expect(within(summary).getByText("Tokens so far: 30 in / 3 out (2 of 3 runs)")).toBeTruthy();
    rerender(<RunTrace view={ended} usage={new Map([...usage, ["v2", { inputTokens: 1, outputTokens: 1 }]])} />);
    expect(within(summary).getByText("Tokens: 31 in / 4 out")).toBeTruthy();
  });

  it("shows a run without readable times as a chip that can be picked", () => {
    const onSelect = vi.fn();
    render(<RunTrace view={fold(walk(), row({ runId: "x", state: "draft", ts: "?", startedAt: undefined }))} now={T0 + 5000} onSelect={onSelect} />);
    const chip = bar("draft, run 1: running, time unknown");
    expect(chip.textContent).toBe("run 1: time unknown");
    fireEvent.click(chip);
    expect(onSelect).toHaveBeenCalledWith("draft", "x");
  });

  it("claims no duration for a run first seen when it had ended", () => {
    render(<RunTrace view={fold(walk(), row({ runId: "x", state: "draft", status: "completed", ts: at(3), startedAt: undefined }))} now={T0 + 5000} />);
    expect(bar("draft, run 1: completed, duration unknown")).toBeTruthy();
  });

  it("marks held and waiting bars by class, for a pattern beside the colour", () => {
    render(
      <RunTrace
        view={fold(walk(), row({ runId: "h", state: "s", awaited: "review" }), row({ runId: "w", state: "s", awaited: "channel" }))}
        now={T0 + 5000}
      />,
    );
    expect(bar("s, run 1: held, 5 s").className).toContain("lb-wf-trace__bar--held");
    expect(bar("s, run 2: waiting, 5 s").className).toContain("lb-wf-trace__bar--waiting");
  });

  it("is lanes alone when compact", () => {
    const { container } = render(<RunTrace view={ended} compact />);
    expect(screen.queryByTestId("trace-summary")).toBeNull();
    expect(container.querySelector(".lb-wf-trace__axis")).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(3);
  });

  it("speaks the host's language, and survives a locale tag Intl refuses", () => {
    render(
      <WorkflowLocaleProvider locale="ru_RU">
        <RunTrace view={ended} />
      </WorkflowLocaleProvider>,
    );
    expect(screen.getByRole("region", { name: "След обхода" })).toBeTruthy();
    expect(bar("review, запуск 2: завершён, 1 мин 12 с").title).toContain("1 подагент");
  });
});

describe("RunTrace's clock", () => {
  const running = row({ runId: "d1", state: "draft" });
  it("ticks once a second while the walk is live, and stops when it ends", () => {
    vi.useFakeTimers({ now: T0 + 2000 });
    const { rerender } = render(<RunTrace view={fold(walk(), running)} />);
    expect(bar("draft, run 1: running, 2 s")).toBeTruthy();
    expect(vi.getTimerCount()).toBe(1);
    act(() => void vi.advanceTimersByTime(3000));
    expect(bar("draft, run 1: running, 5 s")).toBeTruthy();
    expect(vi.getTimerCount()).toBe(1);
    rerender(<RunTrace view={fold(walk({ status: "completed", ts: at(5) }), { ...running, status: "completed", ts: at(5) })} />);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not run for an ended walk, nor when the host gives the time", () => {
    vi.useFakeTimers({ now: T0 + 2000 });
    render(<RunTrace view={ended} />);
    render(<RunTrace view={fold(walk(), running)} now={T0 + 9000} />);
    expect(vi.getTimerCount()).toBe(0);
    expect(bar("draft, run 1: running, 9 s")).toBeTruthy();
  });
});
