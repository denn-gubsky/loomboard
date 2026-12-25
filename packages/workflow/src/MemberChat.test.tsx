// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemberChat } from "./MemberChat";
import { HoldBar } from "./HoldBar";
import type { WalkRunRow } from "./lib/runs";
import type { RunLine } from "./types";

afterEach(cleanup);

const row = (over: Partial<WalkRunRow> = {}): WalkRunRow => ({
  runId: "m1",
  agentId: "a1",
  agent: "dev",
  status: "running",
  ts: "2026-12-25T10:00:00Z",
  state: "develop",
  awaited: "input",
  ...over,
});

/** A conversation the test feeds by hand. */
function talk(first: RunLine[] = []) {
  let push: (lines: RunLine[]) => void = () => undefined;
  const stop = vi.fn();
  const watch = vi.fn((_id: string, onLines: (lines: RunLine[]) => void) => {
    push = onLines;
    onLines(first);
    return stop;
  });
  return { watch, stop, say: (lines: RunLine[]) => push(lines) };
}

describe("MemberChat", () => {
  it("shows what was said as plain text and stops following when closed", () => {
    const t = talk([
      { role: "assistant", kind: "tool", text: "Read" },
      { role: "assistant", kind: "text", text: "<img src=x onerror=alert(1)>\nsecond line" },
    ]);
    const { unmount, container } = render(<MemberChat row={row()} watch={t.watch} send={vi.fn()} />);
    expect(t.watch).toHaveBeenCalledWith("m1", expect.any(Function), expect.any(Function));
    expect(screen.getByText(/onerror=alert/).textContent).toBe("<img src=x onerror=alert(1)>\nsecond line");
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("stopped, waits for you")).toBeTruthy();
    unmount();
    expect(t.stop).toHaveBeenCalled();
  });

  it("sends a message, and shows it only when the conversation carries it", async () => {
    const t = talk([{ role: "assistant", kind: "text", text: "Done with the parser." }]);
    const send = vi.fn(async () => undefined);
    render(<MemberChat row={row()} watch={t.watch} send={send} />);
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: "  keep the old API too  " } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(send).toHaveBeenCalledWith("m1", "keep the old API too"));
    expect(await screen.findByText("Sent. It shows here when the agent has it.")).toBeTruthy();
    expect(box.value).toBe("");
    expect(screen.queryByText("keep the old API too")).toBeNull();
    t.say([
      { role: "assistant", kind: "text", text: "Done with the parser." },
      { role: "user", kind: "text", text: "keep the old API too" },
    ]);
    expect(await screen.findByText("keep the old API too")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Sent. It shows here when the agent has it.")).toBeNull());
  });

  it("sends on Ctrl+Enter, and keeps the text when it was not delivered", async () => {
    const t = talk();
    const send = vi.fn(async () => Promise.reject(new Error("404 not in flight")));
    render(<MemberChat row={row()} watch={t.watch} send={send} />);
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "one more thing" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(send).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    expect(await screen.findByText("Not sent: 404 not in flight")).toBeTruthy();
    expect(box.value).toBe("one more thing");
  });

  it("offers no box for a member that has finished, and says a working one reads the message later", () => {
    const t = talk();
    const { rerender } = render(<MemberChat row={row({ awaited: undefined })} watch={t.watch} send={vi.fn()} />);
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).placeholder).toBe("It reads this after its current step.");
    rerender(<MemberChat row={row({ status: "completed", awaited: undefined })} watch={t.watch} send={vi.fn()} />);
    expect(screen.queryByLabelText("Message")).toBeNull();
    expect(screen.getByText("finished")).toBeTruthy();
  });

  it("says when the conversation could not be read", () => {
    const watch = vi.fn((_id: string, _on: (l: RunLine[]) => void, onError?: (e: unknown) => void) => {
      onError?.(new Error("502"));
      return () => undefined;
    });
    render(<MemberChat row={row()} watch={watch} send={vi.fn()} />);
    expect(screen.getByText("The conversation could not be read: 502")).toBeTruthy();
  });

  it("lets the member go from the conversation", async () => {
    const t = talk();
    const holdRun = vi.fn(async () => undefined);
    render(<MemberChat row={row()} watch={t.watch} send={vi.fn()} holdRun={holdRun} />);
    fireEvent.click(screen.getByRole("button", { name: "Let it go" }));
    await waitFor(() => expect(holdRun).toHaveBeenCalledWith("m1", false));
  });
});

describe("HoldBar: the way into the conversation", () => {
  it("offers the chat when the canvas has one", () => {
    const onChat = vi.fn();
    const { rerender } = render(<HoldBar row={row()} onHold={vi.fn()} onChat={onChat} />);
    fireEvent.click(screen.getByRole("button", { name: "Chat" }));
    expect(onChat).toHaveBeenCalledWith("m1");
    rerender(<HoldBar row={row()} onHold={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Chat" })).toBeNull();
  });
});
