// @vitest-environment jsdom
import { StrictMode, useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoomcycleClient } from "@loomcycle/client";
import Chat, { type ChatProps } from "./Chat";
import type { ChatConversation } from "./types";

let client: LoomcycleClient;
vi.mock("./lib/createClient", () => ({ createLoomcycleClient: () => client }));

type Frame = Record<string, unknown>;
type Transcript = { events: Frame[] };

let release: Array<() => void> = [];
/** A run that parks and stays attached, so the next message steers it. */
async function* parked(...extra: Frame[]) {
  yield { type: "agent", run_id: "r1", session_id: "s1" };
  for (const e of extra) yield e;
  yield { type: "awaiting_input" };
  await new Promise<void>((r) => release.push(r));
}

const calls = {
  runStreaming: vi.fn((_o: unknown): AsyncIterable<unknown> => parked()),
  continueSession: vi.fn((_o: unknown): AsyncIterable<unknown> => parked()),
  sendRunInput: vi.fn(async (..._a: unknown[]) => ({ delivered: true })),
  getTranscript: vi.fn(async (): Promise<Transcript> => ({ events: [] })),
  listRunInterrupts: vi.fn(async () => ({ interrupts: [] })),
  streamRunByID: vi.fn((_id: string): AsyncIterable<unknown> => parked()),
};

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  // Everything the test does not name (agents, speech, the effective config)
  // is refused, as an older loomcycle would.
  client = new Proxy(calls, {
    get: (o, k) => (k in o ? o[k as keyof typeof o] : async () => Promise.reject(new Error("not here"))),
  }) as unknown as LoomcycleClient;
});
afterEach(() => {
  cleanup();
  vi.mocked(console.warn).mockRestore();
  release.splice(0).forEach((r) => r());
  for (const c of Object.values(calls)) c.mockReset();
  calls.runStreaming.mockImplementation(() => parked());
  calls.continueSession.mockImplementation(() => parked());
  calls.sendRunInput.mockResolvedValue({ delivered: true });
  calls.getTranscript.mockResolvedValue({ events: [] });
  calls.listRunInterrupts.mockResolvedValue({ interrupts: [] });
  calls.streamRunByID.mockImplementation(() => parked());
});

const connection = { baseUrl: "http://loomcycle.test" };
const fresh: ChatConversation = { id: "c1", title: "t", baseAgent: "chat/medium", config: {} };
const stored: ChatConversation = { ...fresh, sessionId: "s1", runId: "r1" };

/** A host that keeps the record, the way a real one does. */
function Host({ first, ...props }: { first: ChatConversation } & Partial<ChatProps>) {
  const [conversation, setConversation] = useState(first);
  return (
    <Chat
      connection={connection}
      conversation={conversation}
      onConversationChange={(p) => setConversation((c) => ({ ...c, ...p }))}
      {...props}
    />
  );
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const input = () => screen.getByRole("textbox") as HTMLTextAreaElement;

describe("Chat submit", () => {
  it("sends the host's message as the user, with the same request typing it makes", async () => {
    render(<Host first={fresh} />);
    await settle();
    fireEvent.change(input(), { target: { value: "break it down" } });
    fireEvent.keyDown(input(), { key: "Enter" });
    await waitFor(() => expect(calls.runStreaming).toHaveBeenCalledTimes(1));
    const typed = { ...(calls.runStreaming.mock.calls[0][0] as Frame), signal: null };
    cleanup();

    const onSubmitted = vi.fn();
    render(<Host first={fresh} submit={{ id: 1, text: "break it down" }} onSubmitted={onSubmitted} />);
    await waitFor(() => expect(onSubmitted).toHaveBeenCalledWith(1, true));
    expect(calls.runStreaming).toHaveBeenCalledTimes(2);
    expect({ ...(calls.runStreaming.mock.calls[1][0] as Frame), signal: null }).toEqual(typed);
    expect(screen.getByText("break it down")).toBeTruthy();
  });

  it("sends each id once under StrictMode and re-renders, and steers the live run with the next", async () => {
    const onSubmitted = vi.fn();
    const ui = (id: number, text: string) => (
      <StrictMode>
        <Host first={fresh} submit={{ id, text }} onSubmitted={onSubmitted} />
      </StrictMode>
    );
    const { rerender } = render(ui(1, "one"));
    await waitFor(() => expect(onSubmitted).toHaveBeenCalledWith(1, true));
    rerender(ui(1, "one"));
    await settle();
    expect(calls.runStreaming).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText("one")).toHaveLength(1);

    rerender(ui(2, "two"));
    await waitFor(() => expect(onSubmitted).toHaveBeenCalledWith(2, true));
    expect(calls.sendRunInput).toHaveBeenCalledTimes(1);
    expect(calls.sendRunInput.mock.calls[0].slice(0, 2)).toEqual(["r1", "two"]);
    expect(calls.runStreaming).toHaveBeenCalledTimes(1);
    expect(onSubmitted).toHaveBeenCalledTimes(2);
  });

  it("does not resend the same object to a chat mounted again", async () => {
    const submit = { id: 1, text: "one" };
    const onSubmitted = vi.fn();
    render(<Host first={fresh} submit={submit} onSubmitted={onSubmitted} />);
    await waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    cleanup();
    render(<Host first={fresh} submit={submit} onSubmitted={onSubmitted} />);
    await settle();
    expect(calls.runStreaming).toHaveBeenCalledTimes(1);
  });

  it("waits for the transcript, then resumes the session of an ended run", async () => {
    let loaded!: (t: Transcript) => void;
    calls.getTranscript.mockImplementation(() => new Promise((r) => (loaded = r)));
    calls.streamRunByID.mockImplementation(async function* () {});
    calls.sendRunInput.mockRejectedValue(new Error("run is over"));
    const onSubmitted = vi.fn();
    render(
      <StrictMode>
        <Host first={stored} submit={{ id: "a", text: "go on" }} onSubmitted={onSubmitted} />
      </StrictMode>,
    );
    await settle();
    expect(calls.continueSession).not.toHaveBeenCalled();
    expect(calls.sendRunInput).not.toHaveBeenCalled();
    expect(onSubmitted).not.toHaveBeenCalled();

    await act(async () => loaded({ events: [] }));
    await waitFor(() => expect(onSubmitted).toHaveBeenCalledWith("a", true));
    expect(calls.continueSession).toHaveBeenCalledTimes(1);
    expect(calls.continueSession.mock.calls[0][0]).toMatchObject({ sessionId: "s1" });
    expect(onSubmitted).toHaveBeenCalledTimes(1);
  });

  it("waits while the first run is starting, rather than start a second beside it", async () => {
    let start!: () => void;
    calls.runStreaming.mockImplementation(async function* () {
      await new Promise<void>((r) => (start = r));
      yield* parked();
    });
    const { rerender } = render(<Host first={fresh} submit={{ id: 1, text: "one" }} />);
    await waitFor(() => expect(calls.runStreaming).toHaveBeenCalledTimes(1));
    rerender(<Host first={fresh} submit={{ id: 2, text: "two" }} />);
    await settle();
    expect(calls.sendRunInput).not.toHaveBeenCalled();
    await act(async () => start());
    await waitFor(() => expect(calls.sendRunInput).toHaveBeenCalledTimes(1));
    expect(calls.runStreaming).toHaveBeenCalledTimes(1);
  });

  it("waits while the chat has no agent", async () => {
    const submit = { id: 1, text: "one" };
    const { rerender } = render(<Host first={{ ...fresh, baseAgent: "" }} submit={submit} />);
    await settle();
    expect(calls.runStreaming).not.toHaveBeenCalled();
    rerender(<Host first={fresh} submit={submit} agent="chat/medium" />);
    await waitFor(() => expect(calls.runStreaming).toHaveBeenCalledTimes(1));
  });

  it("reports false when the runtime refuses, with the error in the transcript", async () => {
    // eslint-disable-next-line require-yield
    calls.runStreaming.mockImplementation(async function* () {
      throw new Error("agent is gone");
    });
    const onSubmitted = vi.fn();
    render(<Host first={fresh} submit={{ id: 1, text: "one" }} onSubmitted={onSubmitted} />);
    await waitFor(() => expect(onSubmitted).toHaveBeenCalledWith(1, false));
    expect(screen.getByText(/agent is gone/)).toBeTruthy();
    expect(onSubmitted).toHaveBeenCalledTimes(1);
  });

  it("leaves the user's draft in the input", async () => {
    const { rerender } = render(<Host first={fresh} initialInput="my dra" />);
    await settle();
    fireEvent.change(input(), { target: { value: "my draft" } });
    rerender(<Host first={fresh} initialInput="my dra" submit={{ id: 1, text: "one" }} />);
    await waitFor(() => expect(calls.runStreaming).toHaveBeenCalledTimes(1));
    await settle();
    expect(input().value).toBe("my draft");
  });
});

describe("Chat's translucent prop", () => {
  it("marks the root only when asked, for the styles to key on", () => {
    const { container, rerender } = render(<Host first={fresh} />);
    const root = () => container.querySelector(".loomchat")!;
    expect(root().hasAttribute("data-translucent")).toBe(false);
    rerender(<Host first={fresh} translucent />);
    expect(root().hasAttribute("data-translucent")).toBe(true);
  });
});
