import { describe, expect, it, vi } from "vitest";
import { SessionBusyError, SessionNotFoundError, type AgentEvent, type TranscriptEvent } from "@loomcycle/client";
import { continueOrJoin, latestRunOf } from "./joinBusySession";

const ev = (seq: number, run_id: string): TranscriptEvent =>
  ({ seq, run_id, ts_ns: 0, type: "text", event: {} }) as TranscriptEvent;

const busy = () =>
  new SessionBusyError("another request is in flight on session \"s1\"", { status: 409, code: "session_busy" });

async function* refused(err: Error): AsyncGenerator<AgentEvent> {
  throw err;
}

function fakeClient(opts: { start?: () => AsyncGenerator<AgentEvent>; events?: TranscriptEvent[] } = {}) {
  const calls = {
    continueSession: vi.fn(),
    getTranscript: vi.fn(async () => ({ session_id: "s1", events: opts.events ?? [ev(1, "r-old"), ev(7, "r-live"), ev(5, "r-old")] })),
    sendRunInput: vi.fn(async (run: string) => ({ run_id: run, delivered: true })),
    streamRunByID: vi.fn(),
  };
  const client = {
    continueSession: (o: unknown) => (calls.continueSession(o), (opts.start ?? (() => refused(busy())))()),
    getTranscript: calls.getTranscript,
    sendRunInput: calls.sendRunInput,
    streamRunByID: (run: string, o: unknown) => {
      calls.streamRunByID(run, o);
      return (async function* () {
        yield { type: "text", text: "answer" } as AgentEvent;
      })();
    },
  };
  return { client: client as unknown as Parameters<typeof continueOrJoin>[0], calls };
}

async function collect(it: AsyncIterable<AgentEvent>): Promise<AgentEvent[]> {
  const out: AgentEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

const start = { sessionId: "s1", segments: [], interactive: true };

describe("latestRunOf", () => {
  it("names the run of the newest event, whatever the order", () => {
    expect(latestRunOf([ev(1, "a"), ev(9, "b"), ev(4, "a")])).toBe("b");
  });

  it("names nothing for an empty transcript", () => {
    expect(latestRunOf([])).toBeNull();
  });
});

describe("continueOrJoin", () => {
  it("streams the new run when the session is free, and joins nothing", async () => {
    const { client, calls } = fakeClient({
      start: async function* () {
        yield { type: "agent", run_id: "r-new" } as AgentEvent;
      },
    });
    expect(await collect(continueOrJoin(client, start, { input: async () => "hi" }))).toEqual([{ type: "agent", run_id: "r-new" }]);
    expect(calls.sendRunInput).not.toHaveBeenCalled();
  });

  it("hands the turn to the run holding a busy session, and follows it from the transcript's end", async () => {
    const { client, calls } = fakeClient();
    const out = await collect(continueOrJoin(client, start, { input: async () => "hi" }));
    expect(calls.sendRunInput).toHaveBeenCalledWith("r-live", "hi", { signal: undefined });
    expect(calls.streamRunByID).toHaveBeenCalledWith("r-live", { fromSeq: 7, signal: undefined });
    expect(out).toEqual([
      { type: "agent", run_id: "r-live", session_id: "s1" },
      { type: "text", text: "answer" },
    ]);
  });

  it("re-asserts the chat's settings on the joined run", async () => {
    const { client, calls } = fakeClient();
    await collect(continueOrJoin(client, start, { input: async () => "hi", overrides: { effort: "low" } }));
    expect(calls.sendRunInput).toHaveBeenCalledWith("r-live", "hi", { signal: undefined, overrides: { effort: "low" } });
  });

  it("asks the joined run for no suggested message when the chat shows none", async () => {
    const { client, calls } = fakeClient();
    await collect(continueOrJoin(client, start, { input: async () => "hi", skipSuggestion: true }));
    expect(calls.sendRunInput).toHaveBeenCalledWith("r-live", "hi", { signal: undefined, skipSuggestion: true });
  });

  it("keeps the refusal for a turn that cannot go as input, or a session with no run to find", async () => {
    const a = fakeClient();
    await expect(collect(continueOrJoin(a.client, start, null))).rejects.toBeInstanceOf(SessionBusyError);
    expect(a.calls.getTranscript).not.toHaveBeenCalled();

    const b = fakeClient({ events: [] });
    await expect(collect(continueOrJoin(b.client, start, { input: async () => "hi" }))).rejects.toBeInstanceOf(SessionBusyError);
    expect(b.calls.sendRunInput).not.toHaveBeenCalled();
  });

  it("leaves every other error alone", async () => {
    const { client, calls } = fakeClient({ start: () => refused(new SessionNotFoundError("no session", { status: 404 })) });
    await expect(collect(continueOrJoin(client, start, { input: async () => "hi" }))).rejects.toBeInstanceOf(SessionNotFoundError);
    expect(calls.getTranscript).not.toHaveBeenCalled();
  });

  it("does not join after the new run has started streaming", async () => {
    const { client, calls } = fakeClient({
      start: async function* () {
        yield { type: "agent", run_id: "r-new" } as AgentEvent;
        throw busy();
      },
    });
    await expect(collect(continueOrJoin(client, start, { input: async () => "hi" }))).rejects.toBeInstanceOf(SessionBusyError);
    expect(calls.sendRunInput).not.toHaveBeenCalled();
  });
});
