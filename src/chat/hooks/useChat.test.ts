// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SessionBusyError, type LoomcycleClient } from "@loomcycle/client";
import { useChat } from "./useChat";
import type { ChatConversation } from "../types";
import { pinConversation, type Pins } from "../lib/pinned";

// A fake client covering only what send() reaches.
//
// The stream STAYS OPEN after parking, which is the part that matters: a real
// parked interactive run keeps its stream alive, and that is what leaves
// liveRef true and so ARMS the steer fast path for the next send. A generator
// that returned after `awaiting_input` would leave the steer permanently
// disarmed and quietly turn every steer assertion into a tautology.
function fakeClient() {
  const calls = {
    runStreaming: vi.fn(),
    continueSession: vi.fn(),
    sendRunInput: vi.fn(async () => ({ run_id: "r1", delivered: true })),
    cancelTurn: vi.fn(async () => ({ run_id: "r1", stopped: true, parked: true })),
    agentDef: vi.fn(async () => ({})),
  };
  const open: Array<() => void> = [];
  async function* parked() {
    yield { type: "agent", run_id: "r1", session_id: "s1" };
    yield { type: "awaiting_input" };
    await new Promise<void>((resolve) => open.push(resolve)); // parked, still live
  }
  const client = {
    runStreaming: (o: unknown) => (calls.runStreaming(o), parked()),
    continueSession: (o: unknown) => (calls.continueSession(o), parked()),
    sendRunInput: calls.sendRunInput,
    cancelTurn: calls.cancelTurn,
    agentDef: calls.agentDef,
  } as unknown as LoomcycleClient;
  /** Release every parked stream, so nothing is left pending at teardown. */
  const closeAll = () => open.splice(0).forEach((r) => r());
  return { client, calls, closeAll };
}

const convo = (over: Partial<ChatConversation> = {}): ChatConversation => ({
  id: "c1",
  title: "New chat",
  baseAgent: "chat/medium",
  config: {},
  ...over,
});

/** Drive the hook, letting the host apply patches the way the real app does. */
function driver(initial: ChatConversation, client: LoomcycleClient) {
  let current = initial;
  const onChange = (patch: Partial<ChatConversation>) => {
    current = { ...current, ...patch };
    rerender({ c: current });
  };
  const { result, rerender } = renderHook(
    ({ c }: { c: ChatConversation }) => useChat(client, c, onChange),
    { initialProps: { c: initial } },
  );
  return {
    result,
    send: async (t: string) => {
      await act(async () => {
        await result.current.send(t);
      });
    },
    setConfig: (config: ChatConversation["config"]) => {
      current = { ...current, config };
      act(() => rerender({ c: current }));
    },
    get conversation() {
      return current;
    },
  };
}

describe("useChat — the first send", () => {
  it("runs the BASE agent and never mints an AgentDef", async () => {
    // The fork named the agent `${base}__lb-<uuid8>` and created a def for it,
    // leaking one per custom-config chat that ever sent.
    const { client, calls } = fakeClient();
    const d = driver(convo({ config: { model: "gemma4:latest" } }), client);
    await d.send("hello");
    await waitFor(() => expect(calls.runStreaming).toHaveBeenCalled());
    expect(calls.runStreaming.mock.calls[0][0]).toMatchObject({ agent: "chat/medium" });
    expect(calls.agentDef).not.toHaveBeenCalled();
  });

  it("carries the overlay as per-run overrides", async () => {
    const { client, calls } = fakeClient();
    const d = driver(
      convo({ config: { model: "gemma4:latest", retry_attempts: 0, max_context_tokens: 4096 } }),
      client,
    );
    await d.send("hello");
    await waitFor(() => expect(calls.runStreaming).toHaveBeenCalled());
    expect(calls.runStreaming.mock.calls[0][0]).toMatchObject({
      model: "gemma4:latest",
      retryAttempts: 0, // the meaningful zero has to survive the whole path
      maxContextTokens: 4096,
    });
  });

  it("sends no override keys for a plain chat", async () => {
    const { client, calls } = fakeClient();
    const d = driver(convo(), client);
    await d.send("hello");
    await waitFor(() => expect(calls.runStreaming).toHaveBeenCalled());
    const opts = calls.runStreaming.mock.calls[0][0] as Record<string, unknown>;
    expect("model" in opts).toBe(false);
    expect("maxTokens" in opts).toBe(false);
  });
});

describe("useChat — a settings change mid-conversation", () => {
  // THE HEADLINE DEFECT. The fork was minted once and never regenerated, and the
  // continue path never re-resolved an agent, so every edit after the first send
  // was silently discarded — the panel stayed editable and said nothing.
  it("reaches the next turn", async () => {
    const { client, calls } = fakeClient();
    const d = driver(convo({ sessionId: "s1" }), client);
    await d.send("first");
    await waitFor(() => expect(calls.continueSession).toHaveBeenCalledTimes(1));

    d.setConfig({ model: "claude-sonnet-5" });
    await d.send("second");

    await waitFor(() => expect(calls.continueSession).toHaveBeenCalledTimes(2));
    expect(calls.continueSession.mock.calls[1][0]).toMatchObject({
      model: "claude-sonnet-5",
    });
  });

  it("takes the segments path rather than a steer, which cannot carry a retune", async () => {
    const { client, calls, closeAll } = fakeClient();
    const d = driver(convo({ sessionId: "s1" }), client);
    await d.send("first");
    // The run is parked and its stream is still open, so the steer IS armed —
    // without that this assertion would pass for the wrong reason.
    await waitFor(() => expect(calls.continueSession).toHaveBeenCalledTimes(1));

    d.setConfig({ effort: "high" });
    await d.send("second");

    await waitFor(() => expect(calls.continueSession).toHaveBeenCalledTimes(2));
    expect(calls.sendRunInput).not.toHaveBeenCalled();
    closeAll();
  });

  it("still takes the cheap steer when nothing moved", async () => {
    const { client, calls, closeAll } = fakeClient();
    const d = driver(convo({ sessionId: "s1", config: { effort: "low" } }), client);
    await d.send("first");
    await waitFor(() => expect(calls.continueSession).toHaveBeenCalledTimes(1));

    await d.send("second"); // same overlay
    await waitFor(() => expect(calls.sendRunInput).toHaveBeenCalledTimes(1));
    expect(calls.continueSession).toHaveBeenCalledTimes(1); // no new run
    closeAll();
  });

  it("re-asserts the overlay on every new run, since overrides live with the run", async () => {
    const { client, calls } = fakeClient();
    const d = driver(convo({ sessionId: "s1", config: { effort: "low" } }), client);
    await d.send("first");
    await waitFor(() => expect(calls.continueSession).toHaveBeenCalledTimes(1));
    expect(calls.continueSession.mock.calls[0][0]).toMatchObject({ effort: "low" });
  });
});

describe("useChat — Stop, then the next message", () => {
  it("steers the parked run instead of starting a second one on its session", async () => {
    // A stopped turn leaves its run parked, holding the session: a
    // continueSession then is refused 409 session_busy ("another request is in
    // flight on session"), and every retry with it.
    const { client, calls, closeAll } = fakeClient();
    const d = driver(convo({ sessionId: "s1" }), client);
    await d.send("first");
    await waitFor(() => expect(calls.continueSession).toHaveBeenCalledTimes(1));

    await act(async () => {
      await d.result.current.cancel();
    });
    expect(calls.cancelTurn).toHaveBeenCalledWith("r1", expect.anything());

    await d.send("second");
    await waitFor(() => expect(calls.sendRunInput).toHaveBeenCalledWith("r1", "second", {}));
    expect(calls.continueSession).toHaveBeenCalledTimes(1);
    closeAll();
  });
});

describe("useChat — a file sent to a live run", () => {
  // A live run holds its session, so a turn with a file used to start a new
  // run beside it and be refused 409 session_busy. Text and file blocks go to
  // the live run as input; only an image still needs a new run.
  const pdf = {
    id: "a1", name: "report.pdf", size: 10, kind: "text" as const, status: "ready" as const, estTokens: 3, text: "page one",
  };

  it("hands the file's text to the parked run instead of starting another", async () => {
    const { client, calls, closeAll } = fakeClient();
    const d = driver(convo({ sessionId: "s1" }), client);
    await d.send("first");
    await waitFor(() => expect(calls.continueSession).toHaveBeenCalledTimes(1));

    await act(async () => {
      await d.result.current.send("this is the file", [pdf]);
    });
    await waitFor(() => expect(calls.sendRunInput).toHaveBeenCalledTimes(1));
    expect(calls.sendRunInput).toHaveBeenCalledWith("r1", [
      { type: "untrusted-block", kind: "untrusted", text: "File: report.pdf\n\npage one" },
      { type: "trusted-text", text: "this is the file" },
    ], {});
    expect(calls.continueSession).toHaveBeenCalledTimes(1);
    closeAll();
  });
});

describe("useChat — a document's original for the live run", () => {
  it("puts the PDF into the run's inbox before the turn, and names it there", async () => {
    const { client, calls, closeAll } = fakeClient();
    const order: string[] = [];
    const putInboxFile = vi.fn(async (_run: string, name: string) => {
      order.push("put");
      return { ref: `volume:inbox:documents/${name}`, name, bytes: 4, sha256: "x", media_type: "application/pdf" };
    });
    calls.sendRunInput.mockImplementation(async () => {
      order.push("input");
      return { run_id: "r1", delivered: true };
    });
    Object.assign(client, { putInboxFile });
    const d = driver(convo({ sessionId: "s1" }), client);
    await d.send("first");
    await waitFor(() => expect(calls.continueSession).toHaveBeenCalledTimes(1));

    const pdf = {
      id: "a1", name: "report.pdf", size: 4, kind: "text" as const, status: "ready" as const, estTokens: 1,
      text: "page one", original: new Blob(["%PDF"], { type: "application/pdf" }),
    };
    await act(async () => {
      await d.result.current.send("this is the file", [pdf]);
    });
    await waitFor(() => expect(calls.sendRunInput).toHaveBeenCalledTimes(1));
    expect(putInboxFile).toHaveBeenCalledWith("r1", "report.pdf", pdf.original, expect.anything());
    expect(order).toEqual(["put", "input"]);
    const sent = (calls.sendRunInput.mock.calls[0] as unknown[])[1] as { text: string }[];
    expect(sent.map((b) => b.text)).toContain(
      "The original of the file above is in your run inbox as volume:inbox:documents/report.pdf; read it with the File tool.",
    );
    closeAll();
  });
});

describe("useChat — a session that already has a run in flight", () => {
  // The chat reopened onto a run that had since ended, while another send
  // started the session's next run: a continueSession is then refused 409
  // session_busy ("another request is in flight on session"), and was shown as
  // an error with the message lost.
  it("hands the message to that run and follows it, so the next one steers it too", async () => {
    const open: Array<() => void> = [];
    const calls = {
      continueSession: vi.fn(),
      sendRunInput: vi.fn(async () => ({ run_id: "r-live", delivered: true })),
      streamRunByID: vi.fn(),
    };
    const client = {
      getTranscript: async () => ({
        session_id: "s1",
        events: [{ seq: 3, run_id: "r-live", ts_ns: 0, type: "user_input", event: {} }],
      }),
      continueSession: (o: unknown) => {
        calls.continueSession(o);
        return (async function* () {
          throw new SessionBusyError("another request is in flight on session \"s1\"", { status: 409 });
        })();
      },
      sendRunInput: calls.sendRunInput,
      streamRunByID: (run: string, o: unknown) => {
        calls.streamRunByID(run, o);
        return (async function* () {
          yield { type: "text", text: "Here you go." };
          yield { type: "awaiting_input" };
          await new Promise<void>((r) => open.push(r)); // parked, still live
        })();
      },
    } as unknown as LoomcycleClient;

    const d = driver(convo({ sessionId: "s1" }), client);
    await d.send("first");
    await waitFor(() => expect(d.result.current.running).toBe(false));

    expect(calls.sendRunInput).toHaveBeenCalledWith("r-live", "first", expect.anything());
    expect(calls.streamRunByID).toHaveBeenCalledWith("r-live", expect.objectContaining({ fromSeq: 3 }));
    expect(d.result.current.state.messages.some((m) => "status" in m && m.status === "error")).toBe(false);
    expect(d.conversation.runId).toBe("r-live");

    await d.send("second");
    await waitFor(() => expect(calls.sendRunInput).toHaveBeenLastCalledWith("r-live", "second", {}));
    expect(calls.continueSession).toHaveBeenCalledTimes(1);
    open.splice(0).forEach((r) => r());
  });
});

describe("useChat — a turn the run starts by itself (RFC HL wake)", () => {
  // A stream that parks, then yields whatever the test pushes: what a parked
  // run's attached stream does when a waking channel message starts a turn.
  function wakeableClient() {
    const queue: unknown[] = [];
    let notify: (() => void) | null = null;
    let closed = false;
    async function* stream() {
      yield { type: "agent", run_id: "r1", session_id: "s1" };
      yield { type: "awaiting_input" };
      while (!closed) {
        if (queue.length === 0) await new Promise<void>((r) => (notify = r));
        while (queue.length) yield queue.shift();
      }
    }
    const client = {
      runStreaming: () => stream(),
      cancelTurn: vi.fn(async () => ({ run_id: "r1", stopped: true, parked: true })),
    } as unknown as LoomcycleClient;
    const push = (...events: unknown[]) => {
      queue.push(...events);
      notify?.();
    };
    const close = () => {
      closed = true;
      notify?.();
    };
    return { client, push, close };
  }

  const wake = {
    type: "channel_delivery",
    channel: { channel: "@sim/done", message_id: "m1", scope: "tenant", payload_bytes: 2, payload_preview: "{}", listener: true, wake: true },
  };

  it("shows the woken turn as running, and idle again once the run parks", async () => {
    const { client, push, close } = wakeableClient();
    const d = driver(convo(), client);
    await d.send("start a job");
    await waitFor(() => expect(d.result.current.running).toBe(false));

    await act(async () => push(wake));
    await waitFor(() => expect(d.result.current.running).toBe(true));
    expect(d.result.current.state.messages.map((m) => m.role)).toEqual(["user", "channel"]);

    await act(async () => push({ type: "text", text: "Done." }, { type: "awaiting_input" }));
    await waitFor(() => expect(d.result.current.running).toBe(false));
    close();
  });

  it("does not take the stopped turn's late output for a new turn", async () => {
    const { client, push, close } = wakeableClient();
    const d = driver(convo(), client);
    await d.send("go");
    await act(async () => push(wake));
    await waitFor(() => expect(d.result.current.running).toBe(true));

    await act(async () => {
      await d.result.current.cancel();
    });
    await act(async () => push({ type: "text", text: "…and then" }));
    expect(d.result.current.running).toBe(false);
    close();
  });

  it("shows the next woken turn after a Stop that found no turn to stop", async () => {
    const { client, push, close } = wakeableClient();
    vi.mocked(client.cancelTurn).mockRejectedValueOnce(new Error("409 not mid-turn"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const d = driver(convo(), client);
    await d.send("go");
    await waitFor(() => expect(d.result.current.running).toBe(false));
    await act(async () => {
      await d.result.current.cancel();
    });
    warn.mockRestore();

    await act(async () => push(wake));
    await waitFor(() => expect(d.result.current.running).toBe(true));
    close();
  });
});

describe("useChat — a chat the host pins", () => {
  // <Chat> hands useChat the record with the host's pins over it; this is what
  // a send then carries, and what reaches the host as a patch.
  function pinnedDriver(initial: ChatConversation, pins: Pins, client: LoomcycleClient) {
    let current = initial;
    const patches: Partial<ChatConversation>[] = [];
    const onChange = (patch: Partial<ChatConversation>) => {
      patches.push(patch);
      current = { ...current, ...patch };
      rerender({ c: current });
    };
    const { result, rerender } = renderHook(
      ({ c }: { c: ChatConversation }) => useChat(client, pinConversation(c, pins), onChange),
      { initialProps: { c: initial } },
    );
    return { result, patches, get conversation() { return current; } };
  }

  it("runs the host's agent and model over the user's", async () => {
    const { client, calls, closeAll } = fakeClient();
    const d = pinnedDriver(
      convo({ baseAgent: "chat/medium", config: { model: "user-pick", effort: "high" } }),
      { agent: "support/bot", overrides: { model: "host-model" } },
      client,
    );
    await act(async () => {
      await d.result.current.send("hello");
    });
    await waitFor(() => expect(calls.runStreaming).toHaveBeenCalled());
    expect(calls.runStreaming.mock.calls[0][0]).toMatchObject({ agent: "support/bot", model: "host-model" });
    closeAll();
  });

  it("never writes the host's agent or settings into the record", async () => {
    const { client, calls, closeAll } = fakeClient();
    const d = pinnedDriver(convo({ baseAgent: "" }), { agent: "support/bot", overrides: { model: "host-model" } }, client);
    await act(async () => {
      await d.result.current.send("hello");
    });
    await waitFor(() => expect(calls.runStreaming).toHaveBeenCalled());
    await waitFor(() => expect(d.conversation.runId).toBe("r1"));
    for (const p of d.patches) {
      expect("baseAgent" in p).toBe(false);
      expect("config" in p).toBe(false);
    }
    expect(d.conversation.baseAgent).toBe("");
    expect(d.conversation.config).toEqual({});
    closeAll();
  });
});

describe("useChat — suggested next message (RFC IS)", () => {
  /** A chat whose first turn parked and brought a suggestion. */
  async function suggested(suggestions = true) {
    const calls = { runStreaming: vi.fn(), sendRunInput: vi.fn(async () => ({ run_id: "r1", delivered: true })) };
    let close = () => {};
    async function* stream() {
      yield { type: "agent", run_id: "r1", session_id: "s1" };
      yield { type: "awaiting_input" };
      yield { type: "prompt_suggestion", prompt_suggestion: { text: "run the tests", since_turn: 1 } };
      await new Promise<void>((resolve) => (close = resolve));
    }
    const client = {
      runStreaming: (o: unknown) => (calls.runStreaming(o), stream()),
      sendRunInput: calls.sendRunInput,
    } as unknown as LoomcycleClient;
    const c = convo();
    const { result } = renderHook(() => useChat(client, c, () => {}, undefined, suggestions));
    const send = (t: string, files: Parameters<typeof result.current.send>[1] = []) =>
      act(async () => {
        await result.current.send(t, files);
      });
    await send("first");
    await waitFor(() => expect(result.current.state.suggestion).toEqual({ text: "run the tests" }));
    return { result, calls, send, close: () => close() };
  }

  it("shows it without marking the chat as running", async () => {
    const { result, calls, close } = await suggested();
    expect(result.current.running).toBe(false);
    expect("suggestions" in (calls.runStreaming.mock.calls[0][0] as object)).toBe(false);
    close();
  });

  it("tells the runtime when the message sent is the suggestion", async () => {
    const { result, calls, send, close } = await suggested();
    await send("run the tests");
    expect(calls.sendRunInput).toHaveBeenCalledWith("r1", "run the tests", { suggestionUsed: true });
    expect(result.current.state.suggestion).toBeNull();
    close();
  });

  it("does not say so for an edited one, or one with a file", async () => {
    const edited = await suggested();
    await edited.send("run the tests twice");
    expect(edited.calls.sendRunInput).toHaveBeenCalledWith("r1", "run the tests twice", {});
    edited.close();
    const withFile = await suggested();
    await withFile.send("run the tests", [
      { id: "a1", name: "a.txt", size: 1, kind: "text", status: "ready", text: "x", estTokens: 1 },
    ]);
    expect(withFile.calls.sendRunInput).toHaveBeenCalledWith("r1", expect.any(Array), {});
    withFile.close();
  });

  it("asks a live run for none while they are turned off, and starts a run without a setting a locked token refuses", async () => {
    const { calls, send, close } = await suggested(false);
    expect("suggestions" in (calls.runStreaming.mock.calls[0][0] as object)).toBe(false);
    await send("next");
    expect(calls.sendRunInput).toHaveBeenCalledWith("r1", "next", { skipSuggestion: true });
    close();
  });
});
