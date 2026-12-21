// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { InterruptRow, LoomcycleClient } from "@loomcycle/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import PendingQuestionBar from "./PendingQuestionBar";

afterEach(cleanup);

const row = (extra: Partial<InterruptRow> = {}): InterruptRow => ({
  interrupt_id: "i1",
  run_id: "r1",
  kind: "question",
  status: "pending",
  question: "Ship it?",
  options: ["Yes", "Later", "No"],
  priority: "normal",
  created_at: "2026-12-21T00:00:00Z",
  ...extra,
});

function bar(r: InterruptRow) {
  const resolveInterrupt = vi.fn(async () => ({}));
  const client = { resolveInterrupt } as unknown as LoomcycleClient;
  render(<PendingQuestionBar client={client} runId="r1" row={r} />);
  return resolveInterrupt;
}

describe("PendingQuestionBar recommended options (RFC IQ)", () => {
  it("marks the recommended options and answers with the option's own text", async () => {
    const resolve = bar(row({ recommended: { Yes: 0.95, Later: 0.6 } }));
    const yes = screen.getByRole("button", { name: /^Yes/ });
    expect(yes.className).toBe("rec-strong");
    expect(yes.textContent).toBe("YesRecommended");
    expect(screen.getByRole("button", { name: /^Later/ }).className).toBe("rec-good");
    const no = screen.getByRole("button", { name: "No" });
    expect(no.className).toBe("");
    await act(async () => {
      fireEvent.click(yes);
    });
    // The label is drawn, never sent: the answer is the option itself.
    expect(resolve).toHaveBeenCalledWith("r1", "i1", { answer: "Yes" });
  });

  it("leaves a question with no levels unmarked", () => {
    bar(row());
    for (const o of ["Yes", "Later", "No"]) expect(screen.getByRole("button", { name: o }).className).toBe("");
  });
});
