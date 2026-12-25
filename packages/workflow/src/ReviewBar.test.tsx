// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReviewBar } from "./ReviewBar";
import { StaleReviewError, type HeldAnswer } from "./types";
import type { WalkRunRow } from "./lib/runs";

afterEach(cleanup);

const row: WalkRunRow = { runId: "m1", agentId: "a1", agent: "writer", status: "running", ts: "2026-12-25T10:00:00Z", awaited: "review" };

describe("ReviewBar", () => {
  it("shows the held answer as plain text and sends its round with the verdict", async () => {
    const onVerdict = vi.fn(async () => undefined);
    const readHeld = vi.fn(async (): Promise<HeldAnswer> => ({ round: 2, answer: "<b>draft two</b>" }));
    render(<ReviewBar row={row} onVerdict={onVerdict} readHeld={readHeld} />);
    const held = await screen.findByTestId("held-m1");
    expect(held.textContent).toBe("<b>draft two</b>");
    expect(held.querySelector("b")).toBeNull();
    expect(screen.getByText("Held answer, revision 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(onVerdict).toHaveBeenCalledWith("m1", { action: "approve", round: 2 }));
  });

  it("names no round on a runtime that does not say what is held", async () => {
    const onVerdict = vi.fn(async () => undefined);
    const readHeld = vi.fn(async () => null);
    render(<ReviewBar row={row} onVerdict={onVerdict} readHeld={readHeld} />);
    await waitFor(() => expect(readHeld).toHaveBeenCalled());
    expect(screen.queryByTestId("held-m1")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(onVerdict).toHaveBeenCalledWith("m1", { action: "reject" }));
  });

  it("keeps the answer off the screen where it is already shown, and still sends its round", async () => {
    const onVerdict = vi.fn(async () => undefined);
    const readHeld = vi.fn(async (): Promise<HeldAnswer> => ({ round: 1, answer: "draft" }));
    render(<ReviewBar row={row} onVerdict={onVerdict} readHeld={readHeld} showAnswer={false} />);
    await waitFor(() => expect(readHeld).toHaveBeenCalled());
    expect(screen.queryByTestId("held-m1")).toBeNull();
    await waitFor(() => {
      fireEvent.click(screen.getByRole("button", { name: "Approve" }));
      expect(onVerdict).toHaveBeenCalledWith("m1", { action: "approve", round: 1 });
    });
  });

  it("reads the answer again when the verdict came too late, keeps the feedback, and lets the person rule on what is held now", async () => {
    let round = 2;
    const readHeld = vi.fn(async (): Promise<HeldAnswer> => ({ round, answer: `draft ${round}` }));
    const onVerdict = vi.fn(async (_run: string, v: { round?: number }) => {
      if (v.round === 2) {
        round = 3;
        throw new StaleReviewError("409 round_mismatch", 3);
      }
    });
    render(<ReviewBar row={row} onVerdict={onVerdict} readHeld={readHeld} />);
    await screen.findByText("draft 2");
    fireEvent.change(screen.getByLabelText("Feedback"), { target: { value: "shorter" } });
    fireEvent.click(screen.getByRole("button", { name: "Send back" }));
    expect(await screen.findByText(/Somebody sent this answer back in the meantime/)).toBeTruthy();
    expect(await screen.findByText("draft 3")).toBeTruthy();
    expect((screen.getByLabelText("Feedback") as HTMLTextAreaElement).value).toBe("shorter");
    expect(screen.queryByText(/The verdict was not taken/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(onVerdict).toHaveBeenLastCalledWith("m1", { action: "approve", round: 3 }));
    expect(await screen.findByText("Verdict sent. Waiting for the run…")).toBeTruthy();
  });

  it("sends no verdict while the held answer is being read", async () => {
    const onVerdict = vi.fn(async () => undefined);
    let answer!: (h: HeldAnswer) => void;
    const readHeld = vi.fn(() => new Promise<HeldAnswer>((r) => (answer = r)));
    render(<ReviewBar row={row} onVerdict={onVerdict} readHeld={readHeld} />);
    const approve = screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    fireEvent.click(approve);
    expect(onVerdict).not.toHaveBeenCalled();
    answer({ round: 4, answer: "draft" });
    await waitFor(() => expect(approve.disabled).toBe(false));
    fireEvent.click(approve);
    await waitFor(() => expect(onVerdict).toHaveBeenCalledWith("m1", { action: "approve", round: 4 }));
  });

  it("sends no verdict when the held answer could not be read, and reads it again on request", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const onVerdict = vi.fn(async () => undefined);
    let fail = true;
    const readHeld = vi.fn(async (): Promise<HeldAnswer> => {
      if (fail) throw new Error("502");
      return { round: 2, answer: "draft two" };
    });
    render(<ReviewBar row={row} onVerdict={onVerdict} readHeld={readHeld} />);
    expect(await screen.findByText(/The held answer could not be read/)).toBeTruthy();
    const reject = screen.getByRole("button", { name: "Reject" }) as HTMLButtonElement;
    expect(reject.disabled).toBe(true);
    fireEvent.click(reject);
    expect(onVerdict).not.toHaveBeenCalled();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Read again" }));
    expect(await screen.findByText("draft two")).toBeTruthy();
    fireEvent.click(reject);
    await waitFor(() => expect(onVerdict).toHaveBeenCalledWith("m1", { action: "reject", round: 2 }));
    vi.restoreAllMocks();
  });

  it("shows any other refusal as it is", async () => {
    const onVerdict = vi.fn(async () => Promise.reject(new Error("409 not_held")));
    render(<ReviewBar row={row} onVerdict={onVerdict} />);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(await screen.findByText("The verdict was not taken: 409 not_held")).toBeTruthy();
  });
});
