import { describe, it, expect } from "vitest";
import type { TranscriptResponse } from "@loomcycle/client";
import {
  changedSurfaces,
  chatReducer,
  foldTranscript,
  inboxFilesOf,
  initialChatState,
  surfacesOf,
  type AssistantMessage,
  type ChatState,
  type MessagePart,
  type SurfaceItem,
} from "./eventReducer";
import type { ChatEvent } from "./events";

// Fold a sequence of stream events through the reducer.
function run(events: ChatEvent[], state: ChatState = initialChatState): ChatState {
  return events.reduce((s, event) => chatReducer(s, { kind: "event", event }), state);
}

const ev = (type: string, extra: Partial<ChatEvent> = {}): ChatEvent =>
  ({ type, ...extra }) as ChatEvent;

function assistant(state: ChatState, i: number): AssistantMessage {
  const m = state.messages[i];
  if (m.role !== "assistant") throw new Error(`message ${i} is not assistant`);
  return m;
}

describe("chatReducer — text", () => {
  it("accumulates text deltas into a single text part", () => {
    const s = run([ev("text", { text: "Hel" }), ev("text", { text: "lo" }), ev("done", { stop_reason: "end_turn" })]);
    expect(s.messages).toHaveLength(1);
    const a = assistant(s, 0);
    expect(a.parts).toEqual<MessagePart[]>([{ type: "text", text: "Hello" }]);
    expect(a.status).toBe("done");
    expect(a.stopReason).toBe("end_turn");
  });

  it("starts a new assistant message after done", () => {
    const s = run([
      ev("text", { text: "first" }),
      ev("done"),
      ev("text", { text: "second" }),
    ]);
    expect(s.messages).toHaveLength(2);
    expect(assistant(s, 0).status).toBe("done");
    expect(assistant(s, 1).status).toBe("streaming");
  });
});

describe("chatReducer — thinking", () => {
  it("accumulates thinking separately from text and preserves order", () => {
    const s = run([
      ev("thinking", { text: "hmm" }),
      ev("thinking", { text: "..." }),
      ev("text", { text: "answer" }),
    ]);
    expect(assistant(s, 0).parts).toEqual<MessagePart[]>([
      { type: "thinking", text: "hmm..." },
      { type: "text", text: "answer" },
    ]);
  });

  it("surfaces done.reasoning as a thinking part when none streamed", () => {
    const s = run([ev("text", { text: "answer" }), ev("done", { reasoning: "because X" })]);
    expect(assistant(s, 0).parts).toEqual<MessagePart[]>([
      { type: "thinking", text: "because X" },
      { type: "text", text: "answer" },
    ]);
  });
});

describe("chatReducer — thinking duration", () => {
  it("stamps the duration onto the active thinking part", () => {
    let s = run([ev("thinking", { text: "let me think" })]);
    s = chatReducer(s, { kind: "thinkingDuration", ms: 3200 });
    const tp = assistant(s, 0).parts.find((p) => p.type === "thinking");
    expect(tp).toMatchObject({ type: "thinking", text: "let me think", durationMs: 3200 });
  });

  it("stamps each thinking phase's own duration (most-recent un-stamped)", () => {
    let s = run([ev("thinking", { text: "first" })]);
    s = chatReducer(s, { kind: "thinkingDuration", ms: 1000 });
    s = run(
      [ev("tool_call", { tool_use: { id: "a", name: "x", input: {} } }), ev("thinking", { text: "second" })],
      s,
    );
    s = chatReducer(s, { kind: "thinkingDuration", ms: 2000 });
    const thinks = assistant(s, 0).parts.filter((p) => p.type === "thinking");
    expect(thinks).toHaveLength(2);
    expect(thinks[0]).toMatchObject({ durationMs: 1000 });
    expect(thinks[1]).toMatchObject({ durationMs: 2000 });
  });
});

describe("chatReducer — tools", () => {
  it("pairs tool_result with the matching tool_call (FIFO) and interleaves with text", () => {
    const s = run([
      ev("text", { text: "let me check" }),
      ev("tool_call", { tool_use: { id: "a", name: "search", input: { q: "x" } } }),
      ev("tool_call", { tool_use: { id: "b", name: "read", input: { f: "y" } } }),
      ev("tool_result", { text: "search result" }),
      ev("tool_result", { text: "read result", is_error: true }),
      ev("text", { text: "done" }),
    ]);
    const parts = assistant(s, 0).parts;
    expect(parts[0]).toEqual({ type: "text", text: "let me check" });
    expect(parts[1]).toEqual({ type: "tool", call: { id: "a", name: "search", input: { q: "x" }, result: "search result", isError: undefined } });
    expect(parts[2]).toEqual({ type: "tool", call: { id: "b", name: "read", input: { f: "y" }, result: "read result", isError: true } });
    expect(parts[3]).toEqual({ type: "text", text: "done" });
  });
});

describe("chatReducer — tool calls a stop left without a result", () => {
  const call = (id: string, name = "Interruption") => ev("tool_call", { tool_use: { id, name, input: {} } });
  const result = (id: string, text: string, is_error = true) =>
    ev("tool_result", { tool_use: { id, name: "Interruption", input: {} }, text, is_error });
  const calls = (s: ChatState) =>
    s.messages.flatMap((m) => (m.role === "assistant" ? m.parts.flatMap((p) => (p.type === "tool" ? [p.call] : [])) : []));

  it("gives a cancelled question its result though the reply was closed before it came", () => {
    let s = run([call("q1")]);
    s = chatReducer(s, { kind: "turnStopped" });
    const shown = s.messages.length;
    for (const e of [result("q1", "interruption cancelled"), ev("turn_cancelled"), ev("awaiting_input")]) {
      s = chatReducer(s, { kind: "event", event: e });
    }
    expect(calls(s)).toEqual([{ id: "q1", name: "Interruption", input: {}, result: "interruption cancelled", isError: true }]);
    // The late result opens no empty reply of its own.
    expect(s.messages).toHaveLength(shown);
  });

  it.each(["turn_cancelled", "awaiting_input", "done", "error"])(
    "marks a call that never got a result as stopped at %s",
    (type) => {
      expect(calls(run([call("a"), ev(type as ChatEvent["type"])]))[0].stopped).toBe(true);
    },
  );

  it("matches a result by its call's id, the newest when a provider reuses ids", () => {
    const s = run([call("0"), ev("done"), call("0"), call("1"), result("1", "one", false), result("0", "zero", false)]);
    expect(calls(s).map((c) => c.result)).toEqual([undefined, "zero", "one"]);
  });
});

describe("chatReducer — usage metrics", () => {
  it("folds usage events into metrics", () => {
    const s = run([
      ev("usage", { usage: { input_tokens: 100, output_tokens: 20, max_context_tokens: 200000 } }),
      ev("usage", { usage: { input_tokens: 250, output_tokens: 40 } }),
    ]);
    expect(s.metrics.inputTokens).toBe(350);
    expect(s.metrics.outputTokens).toBe(60);
    expect(s.metrics.contextTokens).toBe(250); // the prompt, not prompt + answer
    expect(s.metrics.maxContextTokens).toBe(200000);
  });
});

describe("chatReducer — compaction", () => {
  it("posts a before→after notice and resets contextTokens to the new footprint", () => {
    let s = run([
      ev("usage", {
        usage: { input_tokens: 78000, output_tokens: 500, max_context_tokens: 200000 },
      }),
    ]);
    expect(s.metrics.contextTokens).toBe(78000); // prompt only

    s = chatReducer(s, { kind: "compacted", before: 78000, after: 515 });
    // The gauge reflects the freed footprint immediately (it used to stay stale
    // until the next turn's usage event); the window ceiling is preserved.
    expect(s.metrics.contextTokens).toBe(515);
    expect(s.metrics.maxContextTokens).toBe(200000);
    // Result lands in the transcript with a unit on BOTH numbers (the old inline
    // label read "78k→515" — no unit on the second).
    const last = assistant(s, s.messages.length - 1);
    expect(last.parts).toEqual([
      { type: "notice", level: "info", text: "Context compacted: 78k → 515 tokens" },
    ]);
  });
});

describe("chatReducer — interrupts", () => {
  it("sets and clears the pending interrupt", () => {
    let s = run([
      ev("interruption_pending", {
        interruption: { interrupt_id: "intr_1", kind: "question", priority: "normal", question: "Proceed?", options: ["yes", "no"] },
      }),
    ]);
    expect(s.pendingInterrupt?.interrupt_id).toBe("intr_1");
    expect(s.pendingInterrupt?.question).toBe("Proceed?");
    s = chatReducer(s, { kind: "clearInterrupt" });
    expect(s.pendingInterrupt).toBeNull();
  });

  it("turnStopped drops the parked question, parks at awaiting_input, and records a notice", () => {
    let s = run([
      ev("text", { text: "working…" }),
      ev("interruption_pending", {
        interruption: { interrupt_id: "intr_1", kind: "question", priority: "normal", question: "Proceed?" },
      }),
    ]);
    expect(s.pendingInterrupt).not.toBeNull();

    s = chatReducer(s, { kind: "turnStopped" });
    expect(s.pendingInterrupt).toBeNull();
    // Session survives → parked and ready for the next message (not terminal).
    expect(s.awaitingInput).toBe(true);
    const last = assistant(s, s.messages.length - 1);
    expect(last.parts).toEqual([{ type: "notice", level: "info", text: "Stopped." }]);
  });
});

describe("chatReducer — user turns and multi-turn replay", () => {
  it("user action closes the open assistant and appends a user message", () => {
    let s = run([ev("text", { text: "hi" })]);
    s = chatReducer(s, { kind: "user", text: "next question" });
    expect(s.messages).toHaveLength(2);
    expect(assistant(s, 0).status).toBe("done");
    expect(s.messages[1]).toEqual({ role: "user", text: "next question" });
  });

  it("rebuilds a multi-turn transcript from replayed events", () => {
    const s = run([
      ev("user_input", { user_input: { text: "q1" } }),
      ev("text", { text: "a1" }),
      ev("done"),
      ev("user_input", { user_input: { text: "q2" } }),
      ev("text", { text: "a2" }),
      ev("done"),
    ]);
    expect(s.messages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(s.messages[0]).toEqual({ role: "user", text: "q1" });
    expect(assistant(s, 3).parts).toEqual<MessagePart[]>([{ type: "text", text: "a2" }]);
  });

  it("ignores ALL steer frames — live echoes and replays alike", () => {
    // Live steers (source api/webui/none) echo the optimistic add; replay steers
    // flatten the role:system system prompt with no role to filter on. None are
    // rendered — user turns come from the optimistic add (live) or role-filtered
    // user_input (reload).
    for (const source of ["api", "webui", "replay", undefined]) {
      const s = run([ev("steer", { user_input: { text: "x", source } })]);
      expect(s.messages).toEqual([]);
    }
  });

  it("does not duplicate a live turn: optimistic user add + the steer echo", () => {
    let s = chatReducer(initialChatState, { kind: "user", text: "hi there" });
    // The live run drains the steer and echoes it back on the same stream.
    s = chatReducer(s, {
      kind: "event",
      event: ev("steer", { user_input: { text: "hi there", source: "api" } }),
    });
    expect(s.messages.filter((m) => m.role === "user")).toHaveLength(1);
  });
});

describe("chatReducer — lifecycle", () => {
  it("captures run and session ids from the agent frame", () => {
    const s = run([ev("agent", { run_id: "run_1", session_id: "sess_1", agent_id: "run_1" })]);
    expect(s.runId).toBe("run_1");
    expect(s.sessionId).toBe("sess_1");
  });

  it("marks awaiting_input and closes the open turn", () => {
    const s = run([ev("text", { text: "parked answer" }), ev("done"), ev("awaiting_input", { awaiting_input: { since_turn: 1 } })]);
    expect(s.awaitingInput).toBe(true);
    expect(assistant(s, 0).status).toBe("done");
  });

  it("finalizes an open turn as error", () => {
    const s = run([ev("text", { text: "partial" }), ev("error", { error: "boom" })]);
    const a = assistant(s, 0);
    expect(a.status).toBe("error");
    expect(a.error).toBe("boom");
  });

  it("emits a standalone error message when no turn is open", () => {
    const s = run([ev("error", { error: "early failure" })]);
    expect(s.messages).toHaveLength(1);
    expect(assistant(s, 0)).toMatchObject({ status: "error", error: "early failure", parts: [] });
  });
});

describe("chatReducer — serving model & provider fallback", () => {
  it("captures the serving provider/model from usage", () => {
    const s = run([
      ev("usage", {
        usage: {
          input_tokens: 10,
          output_tokens: 2,
          model: "deepseek-v4-flash",
          provider: "deepseek",
        },
      } as unknown as Partial<ChatEvent>),
    ]);
    expect(s.servingModel).toBe("deepseek-v4-flash");
    expect(s.servingProvider).toBe("deepseek");
  });

  it("renders provider_fallback inline and updates the serving model", () => {
    const s = run([
      ev("text", { text: "working" }),
      ev("provider_fallback", {
        fallback: {
          failed_provider: "ollama-local",
          failed_model: "gemma4:latest",
          new_provider: "deepseek",
          new_model: "deepseek-v4-flash",
          attempt: 1,
          user_tier: "default",
          reason: "UNAVAILABLE",
        },
      }),
    ]);
    expect(s.servingModel).toBe("deepseek-v4-flash");
    expect(s.servingProvider).toBe("deepseek");
    const notice = assistant(s, 0).parts.find((p) => p.type === "notice");
    expect(notice).toBeTruthy();
    if (notice && notice.type === "notice") {
      expect(notice.level).toBe("warn");
      expect(notice.text).toContain("ollama-local/gemma4:latest");
      expect(notice.text).toContain("deepseek/deepseek-v4-flash");
    }
  });
});

describe("chatReducer — token limits (RFC AW)", () => {
  it("renders a soft limit crossing as a warn notice", () => {
    const s = run([
      ev("text", { text: "working" }),
      ev("limit", {
        limit: {
          scope: "tenant",
          scope_id: "acme",
          severity: "soft",
          window: "month",
          used: 900000,
          limit: 1000000,
          message: "tenant acme soft token budget reached: 900000 of 1000000 tokens this month",
        },
      }),
    ]);
    const notice = assistant(s, 0).parts.find((p) => p.type === "notice");
    expect(notice).toBeTruthy();
    if (notice && notice.type === "notice") {
      expect(notice.level).toBe("warn");
      expect(notice.text).toContain("900000 of 1000000");
    }
  });

  it("renders a hard limit crossing as an error notice", () => {
    const s = run([
      ev("limit", {
        limit: {
          scope: "tenant",
          severity: "hard",
          window: "month",
          used: 1200000,
          limit: 1000000,
          message: "tenant acme hard token budget reached",
        },
      }),
    ]);
    const notice = assistant(s, 0).parts.find((p) => p.type === "notice");
    expect(notice?.type === "notice" && notice.level).toBe("error");
  });

  it("ignores a limit event with no payload", () => {
    const s = run([ev("text", { text: "hi" }), ev("limit", {})]);
    expect(assistant(s, 0).parts.some((p) => p.type === "notice")).toBe(false);
  });
});

describe("chatReducer — reset", () => {
  it("resets to initial, optionally seeding ids", () => {
    const dirty = run([ev("text", { text: "stuff" }), ev("usage", { usage: { input_tokens: 5, output_tokens: 5 } })]);
    const s = chatReducer(dirty, { kind: "reset", seed: { sessionId: "sess_x", runId: "run_x" } });
    expect(s.messages).toEqual([]);
    expect(s.metrics.inputTokens).toBe(0);
    expect(s.sessionId).toBe("sess_x");
    expect(s.runId).toBe("run_x");
  });
});

describe("chatReducer — per-run overrides (RFC DC)", () => {
  // THE REGRESSION. A retune usually lands while nothing is streaming — the run
  // is parked, waiting. Routed through updateOpenAssistant (what `limit` and
  // `provider_fallback` do) the note would FABRICATE a streaming assistant
  // bubble that nothing ever closes, leaving the chat looking permanently busy.
  it("posts a standalone note when nothing is streaming, and opens no bubble", () => {
    const s = run([
      ev("override", { override: { source: "operator", fields: ["max_tokens"] } }),
    ]);
    expect(s.messages).toHaveLength(1);
    const m = assistant(s, 0);
    expect(m.status).toBe("done");
    expect(m.parts).toEqual([
      { type: "notice", level: "info", text: "Run settings changed: max_tokens" },
    ]);
    expect(s.messages.some((x) => x.role === "assistant" && x.status === "streaming")).toBe(
      false,
    );
  });

  // The other half: mid-turn it must JOIN the open message rather than close it,
  // which is why the `compacted` pattern's unconditional closeOpen is also wrong.
  it("joins the open turn when one is streaming, without ending it", () => {
    const s = run([
      ev("text", { text: "thinking about it" }),
      ev("override", { override: { source: "operator", from_model: "a/m1", to_model: "b/m2" } }),
    ]);
    expect(s.messages).toHaveLength(1);
    const m = assistant(s, 0);
    expect(m.status).toBe("streaming");
    const notice = m.parts.find((p) => p.type === "notice");
    expect(notice && notice.type === "notice" && notice.text).toBe(
      "Model changed: a/m1 → b/m2",
    );
  });

  // 1.83.0 emits TWO frames for a routing retune: the operator's request, then
  // the routing the run adopted. Both carry OverrideInfo, so a reader that posts
  // every frame writes the same change twice.
  it("posts one line for a routing retune, not two", () => {
    const s = run([
      ev("override", { override: { source: "operator", fields: ["model"] } }),
      ev("override", {
        override: { source: "operator", from_model: "o/a", to_model: "o/b", fields: ["model"] },
      }),
    ]);
    const notices = s.messages.flatMap((m) =>
      m.role === "assistant" ? m.parts.filter((p) => p.type === "notice") : [],
    );
    expect(notices).toHaveLength(1);
    expect(notices[0].type === "notice" && notices[0].text).toBe(
      "Model changed: o/a → o/b",
    );
  });

  // The request frame is the ONLY frame a tuning-only retune produces — the
  // runtime's frame speaks for routing alone — so dropping it would lose the
  // change entirely.
  it("posts a budget-only retune, which produces no second frame", () => {
    const s = run([
      ev("override", { override: { source: "operator", fields: ["max_tokens", "effort"] } }),
    ]);
    const m = assistant(s, 0);
    const notice = m.parts.find((p) => p.type === "notice");
    expect(notice && notice.type === "notice" && notice.text).toBe(
      "Run settings changed: max_tokens, effort",
    );
  });

  it("ignores an override frame with no payload", () => {
    const before = run([ev("text", { text: "hi" })]);
    const after = run([ev("text", { text: "hi" }), ev("override", {})]);
    expect(after.messages).toEqual(before.messages);
  });
});

describe("chatReducer — context distillation", () => {
  // These fell through `default:` and produced nothing at all, so "it never
  // compacted" and "it compacted and barely helped" were indistinguishable from
  // the chat — which is how a conversation reached the top of its window with
  // nobody able to say whether anything had tried.
  it("posts a note when the runtime compacts", () => {
    const s = run([
      ev("context_compaction", {
        context_compaction: { before_tokens: 18299, after_tokens: 11676, trigger: "auto", summary: "…" },
      }),
    ]);
    const notice = assistant(s, 0).parts.find((p) => p.type === "notice");
    expect(notice && notice.type === "notice" && notice.text).toBe(
      "Context compacted (automatic): 18k → 12k tokens",
    );
  });

  it("posts a note when the runtime recaps", () => {
    const s = run([
      ev("context_recap", { context_recap: { before_tokens: 30000, after_tokens: 9000, recap: "…" } }),
    ]);
    const notice = assistant(s, 0).parts.find((p) => p.type === "notice");
    expect(notice && notice.type === "notice" && notice.text).toContain("Context recapped");
  });

  // The gauge would otherwise keep showing a full window until the next turn's
  // usage event — the exact staleness the manual-compact path already avoids.
  it("moves the gauge to the freed footprint immediately", () => {
    const s = run([
      ev("usage", { usage: { input_tokens: 30000, output_tokens: 0, max_context_tokens: 32768 } }),
      ev("context_recap", { context_recap: { before_tokens: 30000, after_tokens: 9000, recap: "…" } }),
    ]);
    expect(s.metrics.contextTokens).toBe(9000);
    expect(s.metrics.maxContextTokens).toBe(32768);
  });

  it("leaves the gauge alone when the runtime reports no counts", () => {
    const s = run([
      ev("usage", { usage: { input_tokens: 30000, output_tokens: 0, max_context_tokens: 32768 } }),
      ev("context_compaction", { context_compaction: { summary: "x" } }),
    ]);
    expect(s.metrics.contextTokens).toBe(30000);
  });

  it("ignores a distillation frame with no payload", () => {
    const before = run([ev("text", { text: "hi" })]);
    const after = run([ev("text", { text: "hi" }), ev("context_compaction", {})]);
    expect(after.messages).toEqual(before.messages);
  });
});

describe("chatReducer — distillation declined", () => {
  // THE EVENT WHOSE ABSENCE HID THE ORIGINAL PROBLEM. A conversation climbed to
  // the top of its window while recap fired and declined every turn, leaving no
  // marker and no error — so "it never tried" and "it tried and could not"
  // looked identical from the chat.
  it("posts the reason the runtime gave", () => {
    const s = run([
      ev("context_distill_declined", {
        context_distill: {
          mode: "recap",
          reason: "split_declined",
          used_tokens: 23666,
          window_tokens: 32768,
          message: "keep_last_n 6 pins all 7 messages — lower it",
        },
      }),
    ]);
    const notice = assistant(s, 0).parts.find((p) => p.type === "notice");
    expect(notice && notice.type === "notice" && notice.text).toBe(
      "Context recap declined at 72% of the window: keep_last_n 6 pins all 7 messages — lower it",
    );
  });

  // A pre-1.85 runtime sends no severity. Warn is the safe default there —
  // silence was the original defect, so the unknown case errs loud.
  it("warns rather than informs when the runtime states no severity", () => {
    const s = run([
      ev("context_distill_declined", { context_distill: { mode: "recap", reason: "empty_summary" } }),
    ]);
    const notice = assistant(s, 0).parts.find((p) => p.type === "notice");
    expect(notice && notice.type === "notice" && notice.level).toBe("warn");
  });

  it("ignores a frame with no payload", () => {
    const before = run([ev("text", { text: "hi" })]);
    const after = run([ev("text", { text: "hi" }), ev("context_distill_declined", {})]);
    expect(after.messages).toEqual(before.messages);
  });

  // 1.85.0 grades its own declines. A reasoning_keep decline is the operator's
  // setting doing exactly what they asked for; badging that as a warning
  // teaches the reader to ignore the badge, and the next one matters.
  it("takes the level from the runtime's severity", () => {
    const info = run([
      ev("context_distill_declined", {
        context_distill: { mode: "recap", reason: "reasoning_keep", severity: "info" },
      }),
    ]);
    expect(assistant(info, 0).parts.find((p) => p.type === "notice")).toMatchObject({
      level: "info",
    });

    const warning = run([
      ev("context_distill_declined", {
        context_distill: { mode: "compaction", reason: "split_declined", severity: "warning" },
      }),
    ]);
    expect(assistant(warning, 0).parts.find((p) => p.type === "notice")).toMatchObject({
      level: "warn",
    });
  });
});

describe("chatReducer — context_exhausted (loomcycle 1.85.0)", () => {
  // Captured from truenas.local:8787 on v1.85.0. Distinct from a decline by the
  // runtime's own insistence: a decline is routine and sometimes correct, this
  // says the window is not being reclaimed and the run is heading for the
  // provider's limit. Falling through `default:` made it invisible.
  const payload = {
    used_tokens: 19469,
    window_tokens: 2048,
    used_pct: 950,
    verdicts: [
      { mode: "recap", reason: "reasoning_keep" },
      { mode: "compaction", reason: "split_declined" },
    ],
    message:
      "context not reclaimed: 950% of the window (19469/2048 tokens) is in use and " +
      "distillation did not shrink it",
  };

  it("posts the runtime's line", () => {
    const s = run([ev("context_exhausted", { context_exhausted: payload })]);
    const notice = assistant(s, 0).parts.find((p) => p.type === "notice");
    expect(notice && notice.type === "notice" && notice.text).toBe(
      "Context not reclaimed: 950% of the window (19469/2048 tokens) is in use and " +
        "distillation did not shrink it",
    );
  });

  it("outranks a decline — this is the one the reader must act on", () => {
    const s = run([ev("context_exhausted", { context_exhausted: payload })]);
    expect(assistant(s, 0).parts.find((p) => p.type === "notice")).toMatchObject({
      level: "error",
    });
  });

  it("joins an open turn rather than standing alone mid-stream", () => {
    const s = run([
      ev("text", { text: "answer" }),
      ev("context_exhausted", { context_exhausted: payload }),
    ]);
    expect(s.messages).toHaveLength(1);
    expect(assistant(s, 0).parts.some((p) => p.type === "notice")).toBe(true);
  });

  it("ignores a frame with no payload", () => {
    const before = run([ev("text", { text: "hi" })]);
    const after = run([ev("text", { text: "hi" }), ev("context_exhausted", {})]);
    expect(after.messages).toEqual(before.messages);
  });

  // FLAGGED BY THE RUNTIME AUTHOR: a genuine exhaustion still fires POST-TURN,
  // after `done` has closed the assistant message. That is a third arrival
  // shape — not mid-stream (there is no open turn to join) and not cold (there
  // IS a prior message). It must stand alone rather than be dropped or
  // retro-fitted into a turn the user has already read.
  it("stands alone when it arrives after the turn has closed", () => {
    const s = run([
      ev("text", { text: "the answer" }),
      ev("done", {}),
      ev("context_exhausted", { context_exhausted: payload }),
    ]);
    const last = s.messages[s.messages.length - 1];
    if (last.role !== "assistant") throw new Error("last message is not assistant");
    const notice = last.parts.find((p) => p.type === "notice");
    expect(notice).toMatchObject({ level: "error" });

    // and it did NOT reopen or mutate the finished turn
    const answer = s.messages[0];
    if (answer.role !== "assistant") throw new Error("first message is not assistant");
    expect(answer.status).toBe("done");
    expect(answer.parts.some((p) => p.type === "notice")).toBe(false);
  });
});

describe("chatReducer — capability_inert", () => {
  // As loomcycle 1.122+ emits it at run start for a tool the caller's access
  // rules remove (internal/api/http/acl_gate.go emitACLRemovedTools).
  const acl = {
    tool: "Bash",
    gate: "acl",
    message:
      "tool Bash is granted by the agent definition but the caller's access-control rules do not allow invoking it; it is withheld from this run",
  };

  it("says a tool is withheld by the access rules", () => {
    const s = run([ev("capability_inert", { capability_inert: acl })]);
    expect(assistant(s, 0).parts.find((p) => p.type === "notice")).toEqual({
      type: "notice",
      level: "warn",
      text: "Bash is withheld from this run by your access rules.",
    });
  });

  it("keeps the server's line for another gate, which names the key to set", () => {
    const msg = "tool Memory is granted but memory_scopes grants nothing";
    const s = run([ev("capability_inert", { capability_inert: { tool: "Memory", gate: "memory_scopes", message: msg } })]);
    const notice = assistant(s, 0).parts.find((p) => p.type === "notice");
    expect(notice && notice.type === "notice" && notice.text).toBe(msg);
  });

  it("joins the open turn when the rules take a tool away mid-run", () => {
    const s = run([ev("text", { text: "working" }), ev("capability_inert", { capability_inert: acl })]);
    expect(s.messages).toHaveLength(1);
    expect(assistant(s, 0).parts.map((p) => p.type)).toEqual(["text", "notice"]);
  });
});

describe("chatReducer — workspace pages (surface)", () => {
  const opened = (id: string, extra: Record<string, unknown> = {}): ChatEvent =>
    ev("surface", {
      surface: { exposure_id: id, workspace: "app", title: "Sales chart", kind: "page", base_path: `/v1/workspaces/exposures/${id}/`, expires_at: "2026-11-28T15:00:00Z", ...extra },
    });
  const closed = (id: string, reason: string): ChatEvent =>
    ev("surface_closed", { surface: { exposure_id: id, reason } });
  const surfaces = (s: ChatState) => surfacesOf(s.messages);

  it("keeps a persistent surface live and parked when its run ends, until a run draws it again or it closes", () => {
    const parked = ev("surface_parked", { surface: { exposure_id: "e1" } });
    const s = run([opened("e1"), parked]);
    expect(surfaces(s)[0]).toMatchObject({ state: "live", parked: true });
    expect(surfaces(run([opened("e1"), parked, opened("e1")]))[0].parked).toBeUndefined();
    expect(surfaces(run([opened("e1"), parked, closed("e1", "expired")]))[0]).toEqual(
      expect.objectContaining({ state: "closed", closedReason: "expired" }),
    );
    expect(surfaces(run([opened("e1"), parked, closed("e1", "expired")]))[0].parked).toBeUndefined();
    // A closed page is not parked again.
    expect(surfaces(run([opened("e1"), closed("e1", "released"), parked]))[0]).not.toHaveProperty("parked");
  });

  it("marks a FluidUI surface (fluid: 1), and only that", () => {
    expect(surfaces(run([opened("e1", { fluid: 1 })]))[0].fluid).toBe(true);
    expect(surfaces(run([opened("e1")]))[0].fluid).toBeUndefined();
    expect(surfaces(run([opened("e1", { fluid: true })]))[0].fluid).toBeUndefined();
  });

  it("shows an opened page as a live surface part in the turn that published it", () => {
    const s = run([
      ev("tool_call", { tool_use: { id: "t1", name: "Workspace", input: { op: "expose" } } }),
      opened("e1"),
      ev("tool_result", { text: "exposed" }),
      ev("text", { text: "Here it is." }),
    ]);
    expect(s.messages).toHaveLength(1);
    const a = assistant(s, 0);
    expect(a.parts.map((p) => p.type)).toEqual(["tool", "surface", "text"]);
    expect(a.parts[1]).toEqual<MessagePart>({
      type: "surface",
      surface: {
        exposureId: "e1",
        kind: "page",
        state: "live",
        title: "Sales chart",
        workspace: "app",
        basePath: "/v1/workspaces/exposures/e1/",
        expiresAt: "2026-11-28T15:00:00Z",
      },
    });
    // The tool result still lands on the tool call, not on the page.
    expect((a.parts[0] as Extract<MessagePart, { type: "tool" }>).call.result).toBe("exposed");
  });

  it("marks the page closed with its reason, turns after it was opened", () => {
    const s = run([
      opened("e1"),
      ev("done", { stop_reason: "end_turn" }),
      ev("user_input", { user_input: { text: "thanks" } } as Partial<ChatEvent>),
      ev("text", { text: "ok" }),
      ev("done"),
      closed("e1", "idle"),
    ]);
    expect(surfaces(s)).toEqual([expect.objectContaining({ exposureId: "e1", state: "closed", closedReason: "idle" })]);
    // The close adds no message of its own.
    expect(s.messages).toHaveLength(3);
  });

  it("ignores a close for a page the chat never saw", () => {
    const before = run([ev("text", { text: "hi" }), ev("done")]);
    const after = run([closed("other", "released")], before);
    expect(after.messages).toBe(before.messages);
  });

  it("updates the same page when its id comes again, and never reopens a closed one", () => {
    const s = run([opened("e1"), opened("e1", { expires_at: "2026-11-28T16:00:00Z", title: undefined })]);
    expect(surfaces(s)).toEqual([expect.objectContaining({ expiresAt: "2026-11-28T16:00:00Z", title: "Sales chart", state: "live" })]);
    const c = run([closed("e1", "unexposed"), opened("e1")], s);
    expect(surfaces(c)).toEqual([expect.objectContaining({ state: "closed", closedReason: "unexposed" })]);
  });

  it("stands alone as a finished message when no turn is streaming", () => {
    const s = run([ev("text", { text: "hi" }), ev("done"), opened("e1", { kind: "panel" })]);
    expect(s.messages).toHaveLength(2);
    expect(assistant(s, 1).status).toBe("done");
    expect(surfaces(s)).toEqual([expect.objectContaining({ kind: "panel" })]);
  });

  it("rebuilds the last state of each page from a transcript, closes written after the run included", () => {
    const messages = foldTranscript({
      session_id: "s1",
      events: [
        { seq: 1, run_id: "r1", type: "text", event: { type: "text", text: "Built two apps." } },
        { seq: 2, run_id: "r1", type: "surface", event: { type: "surface", surface: { exposure_id: "a", title: "A", kind: "page" } } },
        { seq: 3, run_id: "r1", type: "surface", event: { type: "surface", surface: { exposure_id: "b", title: "B", kind: "panel" } } },
        { seq: 4, run_id: "r1", type: "done", event: { type: "done", stop_reason: "end_turn" } },
        { seq: 5, run_id: "r1", type: "surface_closed", event: { type: "surface_closed", surface: { exposure_id: "a", reason: "released" } } },
      ],
    } as unknown as TranscriptResponse);
    expect(surfacesOf(messages).map((x) => [x.exposureId, x.state, x.closedReason])).toEqual([
      ["a", "closed", "released"],
      ["b", "live", undefined],
    ]);
  });
});

describe("chatReducer — workspace lost and ready (loomcycle 1.180)", () => {
  const opened = (id: string): ChatEvent =>
    ev("surface", { surface: { exposure_id: id, workspace: "game", kind: "page", fluid: 1 } });
  const lost = (surfaces?: { exposure_id: string; page_kept: boolean }[]): ChatEvent =>
    ev("workspace_lost", { workspace_state: { workspace: "game", ...(surfaces && { surfaces }) } });
  const ready = (surfaces?: { exposure_id: string; page_kept: boolean }[]): ChatEvent =>
    ev("workspace_ready", { workspace_state: { workspace: "game", ...(surfaces && { surfaces }) } });
  const notices = (s: ChatState) =>
    s.messages.flatMap((m) => (m.role === "assistant" ? m.parts : [])).filter((p) => p.type === "notice");

  it("pauses a kept page while its workspace is lost, and resumes it when ready", () => {
    const paused = run([opened("e1"), ev("done"), lost([{ exposure_id: "e1", page_kept: true }])]);
    expect(surfacesOf(paused.messages)).toEqual([expect.objectContaining({ state: "live", paused: true })]);
    const back = run([ready([{ exposure_id: "e1", page_kept: true }])], paused);
    expect(surfacesOf(back.messages)[0]).toEqual(expect.objectContaining({ state: "live" }));
    expect(surfacesOf(back.messages)[0]).not.toHaveProperty("paused");
  });

  it("leaves a page that was not kept to its own close", () => {
    const s = run([opened("e1"), lost([{ exposure_id: "e1", page_kept: false }])]);
    expect(surfacesOf(s.messages)[0]).not.toHaveProperty("paused");
  });

  it("says the workspace was lost and is ready again, with or without a page", () => {
    const s = run([ev("text", { text: "hi" }), ev("done"), lost(), ready()]);
    expect(notices(s).map((n) => n.type === "notice" && [n.level, n.text])).toEqual([
      ["warn", expect.stringContaining("Workspace game was lost")],
      ["info", "Workspace game is ready again."],
    ]);
  });

  it("ignores an event without a workspace", () => {
    const before = run([ev("text", { text: "hi" }), ev("done")]);
    expect(run([ev("workspace_lost", {})], before)).toBe(before);
  });

  it("reports a pause and a resume as changes to the host", () => {
    const live = surfacesOf(run([opened("e1")]).messages);
    const paused = surfacesOf(run([opened("e1"), lost([{ exposure_id: "e1", page_kept: true }])]).messages);
    expect(changedSurfaces(live, paused).map((x) => x.exposureId)).toEqual(["e1"]);
    expect(changedSurfaces(paused, live).map((x) => x.exposureId)).toEqual(["e1"]);
  });
});

describe("chatReducer — inbox files (file_captured)", () => {
  const captured = (ref: string, run_id = "r1"): ChatEvent =>
    ev("file_captured", { file: { ref, media_type: "application/pdf", size: 38013, sha256: "ab", origin: "render", run_id } });

  it("shows a kept file as a file part in the turn whose tool kept it", () => {
    const s = run([
      ev("tool_call", { tool_use: { id: "t1", name: "File", input: { op: "render" } } }),
      captured("volume:inbox:rendered/a.pdf"),
      ev("tool_result", { text: "{}" }),
    ]);
    expect(assistant(s, 0).parts.map((p) => p.type)).toEqual(["tool", "file"]);
    expect(inboxFilesOf(s.messages)).toEqual([
      { path: "rendered/a.pdf", runId: "r1", mediaType: "application/pdf", size: 38013, origin: "render" },
    ]);
  });

  it("shows the same capture once, and a later run's file of the same name again", () => {
    const s = run([
      captured("volume:inbox:rendered/a.pdf"),
      captured("volume:inbox:rendered/a.pdf"),
      captured("volume:inbox:rendered/a.pdf", "r2"),
    ]);
    expect(inboxFilesOf(s.messages).map((f) => f.runId)).toEqual(["r1", "r2"]);
  });

  it("ignores a capture outside the inbox", () => {
    const before = run([ev("text", { text: "hi" }), ev("done")]);
    expect(run([captured("volume:default:a.pdf")], before)).toBe(before);
  });

  it("rebuilds the files from a transcript", () => {
    const messages = foldTranscript({
      session_id: "s1",
      events: [
        { seq: 1, run_id: "r1", type: "file_captured", event: { type: "file_captured", file: { ref: "volume:inbox:rendered/a.pdf", media_type: "application/pdf", size: 1, sha256: "x", origin: "render", run_id: "r1" } } },
        { seq: 2, run_id: "r1", type: "text", event: { type: "text", text: "Here it is." } },
      ],
    } as unknown as TranscriptResponse);
    expect(inboxFilesOf(messages).map((f) => [f.path, f.runId])).toEqual([["rendered/a.pdf", "r1"]]);
  });
});

describe("changedSurfaces", () => {
  const page = (id: string, extra: Partial<SurfaceItem> = {}): SurfaceItem => ({ exposureId: id, kind: "page", state: "live", ...extra });

  it("reports pages that are new or changed, and leaves unchanged ones out", () => {
    const prev = [page("a"), page("b")];
    const next = [page("a"), page("b", { state: "closed", closedReason: "idle" }), page("c")];
    expect(changedSurfaces(prev, next).map((s) => s.exposureId)).toEqual(["b", "c"]);
  });

  it("reports nothing when the pages are the same", () => {
    expect(changedSurfaces([page("a", { title: "x" })], [page("a", { title: "x" })])).toEqual([]);
  });
});

describe("chatReducer — channel deliveries (RFC HL)", () => {
  const delivery = (id: string, extra: Record<string, unknown> = {}): ChatEvent =>
    ({
      type: "channel_delivery",
      channel: { channel: "@sim/done", message_id: id, scope: "tenant", payload_bytes: 2, payload_preview: "{}", listener: true, ...extra },
    }) as unknown as ChatEvent;

  it("shows a waking delivery on a parked run as a channel row between the two replies", () => {
    const s = run([
      ev("text", { text: "Started the job." }),
      ev("awaiting_input"),
      delivery("m1", { wake: true }),
      ev("text", { text: "The job is done." }),
    ]);
    expect(s.messages.map((m) => m.role)).toEqual(["assistant", "channel", "assistant"]);
    expect(s.messages[1]).toEqual({
      role: "channel",
      deliveries: [{ messageId: "m1", channel: "@sim/done", preview: "{}", wake: true }],
    });
    expect(s.awaitingInput).toBe(false);
  });

  it("never turns a delivery into a user message", () => {
    const s = run([delivery("m1")]);
    expect(s.messages.some((m) => m.role === "user")).toBe(false);
  });

  it("groups one batch's deliveries into one row", () => {
    const s = run([delivery("m1"), delivery("m2")]);
    expect(s.messages).toHaveLength(1);
    expect(s.messages[0].role === "channel" && s.messages[0].deliveries.map((d) => d.messageId)).toEqual(["m1", "m2"]);
  });

  it("shows a message once when it is delivered again", () => {
    const s = run([delivery("m1"), ev("text", { text: "ok" }), ev("awaiting_input"), delivery("m1")]);
    expect(s.messages.filter((m) => m.role === "channel")).toHaveLength(1);
  });

  it("closes the reply a delivery joins mid-turn, and continues the turn below it", () => {
    const s = run([ev("text", { text: "Working" }), delivery("m1"), ev("text", { text: "Got it" }), ev("done")]);
    expect(s.messages.map((m) => m.role)).toEqual(["assistant", "channel", "assistant"]);
    expect(assistant(s, 0).status).toBe("done");
    expect(assistant(s, 2).status).toBe("done");
  });

  it("shows nothing for a subscribe's delivery, which is not input to the run", () => {
    const s = run([ev("channel_delivery", { channel: { channel: "news", message_id: "m1" } } as unknown as Partial<ChatEvent>)]);
    expect(s.messages).toHaveLength(0);
  });
});

describe("chatReducer — the same message twice in a transcript", () => {
  const copy = (extra: Record<string, unknown>): ChatEvent =>
    ({
      type: "channel_delivery",
      channel: { channel: "@game/events", message_id: "m1", scope: "tenant", payload_bytes: 2, payload_preview: "{}", listener: true, wake: true, ...extra },
    }) as unknown as ChatEvent;

  it("keeps who published it from the delivery event that follows the channel_input row", () => {
    // A transcript holds the channel_input row first (no kind for a person),
    // then the channel_delivery event that names the person. Keeping only the
    // first would show the person's own event as the app's after a reload.
    const s = run([copy({ payload: { fluid: 1 } }), copy({ publisher_kind: "person", payload: { fluid: 1 } })]);
    expect(s.messages).toHaveLength(1);
    const row = s.messages[0];
    expect(row.role === "channel" && row.deliveries).toEqual([
      expect.objectContaining({ messageId: "m1", publisherKind: "person" }),
    ]);
  });

  it("never lets a later copy change who published it", () => {
    const s = run([copy({ publisher_kind: "app" }), copy({ publisher_kind: "person" })]);
    const row = s.messages[0];
    expect(row.role === "channel" && row.deliveries[0].publisherKind).toBe("app");
  });
});

describe("eventReducer — suggested next message (RFC IS)", () => {
  const suggest = (text: string) => ev("prompt_suggestion", { prompt_suggestion: { text, since_turn: 1 } });
  const parked = [ev("text", { text: "Done." }), ev("done"), ev("awaiting_input")];

  it("keeps the suggestion of a parked run, and adds nothing to the transcript", () => {
    const before = run(parked);
    const s = run([...parked, suggest("run the tests")]);
    expect(s.suggestion).toEqual({ text: "run the tests" });
    expect(s.awaitingInput).toBe(true);
    expect(s.messages).toEqual(before.messages);
  });

  it.each(["text", "awaiting_input", "channel_delivery", "error"])("drops it on a later %s event", (type) => {
    expect(run([...parked, suggest("run the tests"), ev(type as ChatEvent["type"])]).suggestion).toBeNull();
  });

  it("keeps it through an admission report, which is no activity", () => {
    expect(run([...parked, suggest("run the tests"), ev("queued")]).suggestion).toEqual({ text: "run the tests" });
  });

  it("drops it when the user sends, and ignores one that arrives after", () => {
    let s = run([...parked, suggest("run the tests")]);
    s = chatReducer(s, { kind: "user", text: "something else" });
    expect(s.suggestion).toBeNull();
    s = chatReducer(s, { kind: "event", event: suggest("run the tests") });
    expect(s.suggestion).toBeNull();
  });

  it("ignores an empty one", () => {
    expect(run([...parked, suggest("")]).suggestion).toBeNull();
  });
});
