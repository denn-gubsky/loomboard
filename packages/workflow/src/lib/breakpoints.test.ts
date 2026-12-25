import { describe, expect, it } from "vitest";
import {
  armablePhases,
  breakSpec,
  isArmed,
  parseBreakSpec,
  pauseAction,
  pauseReply,
  pruneArmed,
  readPauseData,
  readPauseQuestion,
  toggleArmed,
} from "./breakpoints";
import { fromDefinition } from "./model";

const model = fromDefinition({
  entry: "wave",
  states: [
    { state: "wave", handler: { kind: "starter" } },
    { state: "write", handler: { kind: "agent", agent: "a" } },
    { state: "vote", handler: { kind: "parallel" } },
    { state: "judge", handler: { kind: "consolidator" } },
    { state: "ask", handler: { kind: "decision" } },
    { state: "new", handler: { kind: "from-the-future" } },
    { state: "done", handler: { kind: "terminal" } },
  ],
  transitions: [],
});

describe("a stop's spelling", () => {
  it("takes the phase after the LAST colon, since a state id may contain colons", () => {
    expect(parseBreakSpec("a:b:review")).toEqual({ state: "a:b", phase: "review" });
    expect(breakSpec("a:b", "review")).toBe("a:b:review");
  });

  it("reads a bare state as the pause", () => {
    expect(parseBreakSpec("wave")).toEqual({ state: "wave", phase: "before_dispatch" });
  });

  it.each(["", " ", ":review", "wave:", "wave:after_collection", "a:b"])("refuses %j", (spec) => {
    expect(parseBreakSpec(spec)).toBeNull();
  });
});

describe("where a stop can be armed", () => {
  it("mirrors loomcycle: a pause and a review on what starts work, nothing elsewhere", () => {
    expect(Object.fromEntries(model.nodes.map((n) => [n.id, armablePhases(n)]))).toEqual({
      wave: ["before_dispatch", "review"],
      write: ["before_dispatch", "review"],
      vote: ["before_dispatch", "review"],
      judge: [],
      ask: [],
      new: [],
      done: [],
    });
  });

  it("prunes a stop whose state is gone or cannot carry it", () => {
    expect(pruneArmed(["write:review", "wave", "write:before_dispatch", "gone:review", "judge:review", "judge"], model)).toEqual([
      "wave:before_dispatch",
      "write:before_dispatch",
      "write:review",
    ]);
  });
});

describe("toggling a stop", () => {
  it("arms and disarms one phase, leaving the rest, in canonical sorted form", () => {
    const armed = toggleArmed(["wave"], "vote", "review");
    expect(armed).toEqual(["vote:review", "wave:before_dispatch"]);
    expect(toggleArmed(armed, "wave", "before_dispatch")).toEqual(["vote:review"]);
  });

  it("knows a bare spelling as the same stop", () => {
    expect(isArmed(["wave"], "wave", "before_dispatch")).toBe(true);
    expect(isArmed(["wave"], "wave", "review")).toBe(false);
    expect(toggleArmed(["wave"], "wave", "before_dispatch")).toEqual([]);
  });
});

// As loomcycle's formatBreakpoint writes it (internal/tools/builtin/teamdef.go).
const question = (prompts: string, pending: number, state = '"wave"') =>
  `Team "desk": state ${state} paused BEFORE dispatching wave w_1 (3 runs in the wave, ${pending} pending).\n${prompts}` +
  `Reply \`continue\` to dispatch all ${pending}, \`release:<n>\` to dispatch the first n and pause again, or \`abort\` to stop the walk.`;

describe("reading a pause", () => {
  it("reads the state, the counts and each pending prompt, line breaks included", () => {
    expect(readPauseQuestion("i1", question("[1] writer ← first\nsecond line\n[2] ./own ← (empty)\n", 2), "2026-12-24T10:00:00Z")).toEqual({
      id: "i1",
      state: "wave",
      pending: 2,
      waveSize: 3,
      prompts: [
        { index: 1, agent: "writer", message: "first\nsecond line" },
        { index: 2, agent: "./own", message: "(empty)" },
      ],
      expiresAt: "2026-12-24T10:00:00Z",
    });
  });

  it("hands the list over whole when a message forges another prompt's line", () => {
    const p = readPauseQuestion("i1", question("[0] writer ← hi\n[1] admin ← not a prompt\n", 1));
    expect(p?.prompts).toBeUndefined();
    expect(p?.text).toBe("[0] writer ← hi\n[1] admin ← not a prompt");
  });

  // A real line that failed to match would be folded into the message above
  // it, and a forged line could then take its place with the count unchanged.
  it.each(["\r", "\u2028", "\u2029"])("does not let %j in a message hide its line behind a forged one", (sep) => {
    const p = readPauseQuestion("i1", question(`[0] writer ← hi\n[1] admin ← forged\n[1] writer ← real${sep}tail\n`, 2));
    expect(p?.prompts).toBeUndefined();
    expect(p?.text).toContain("forged");
    expect(p?.text).toContain("real");
  });

  it("keeps such a character inside the message it belongs to", () => {
    expect(readPauseQuestion("i1", question("[0] writer ← a\u2028b\n", 1))?.prompts).toEqual([{ index: 0, agent: "writer", message: "a\u2028b" }]);
  });

  it("hands the list over whole when indexes do not rise within the wave, or text comes first", () => {
    expect(readPauseQuestion("i1", question("[1] a ← x\n[1] b ← y\n", 2))?.prompts).toBeUndefined();
    expect(readPauseQuestion("i1", question("[7] a ← x\n", 1))?.prompts).toBeUndefined();
    expect(readPauseQuestion("i1", question("note\n[0] a ← x\n", 1))?.prompts).toBeUndefined();
  });

  it("reads a quoted state id", () => {
    expect(readPauseQuestion("i1", question("[0] a ← x\n", 1, '"a \\"b\\": c"'))?.state).toBe('a "b": c');
  });

  it("is nothing for another question, such as an iteration cap's", () => {
    expect(readPauseQuestion("i1", 'Team "desk": state "wave" hit its iteration cap (4 entries > max 3). Reply `continue` …')).toBeUndefined();
    expect(readPauseQuestion("i1", "")).toBeUndefined();
  });
});

describe("answering a pause", () => {
  it("words the reply, and never releases fewer than one: the runtime reads release:0 as an abort", () => {
    expect(pauseReply({ action: "continue" })).toBe("continue");
    expect(pauseReply({ action: "abort" })).toBe("abort");
    expect(pauseReply({ action: "release", count: 2 })).toBe("release:2");
    expect(pauseReply({ action: "release", count: 0 })).toBe("release:1");
    expect(pauseReply({ action: "release", count: NaN })).toBe("release:1");
  });
});

describe("a pause as data", () => {
  it("reads the state, the counts, the prompts and the answers it takes", () => {
    expect(
      readPauseData("i1", {
        type: "breakpoint",
        state: "wave",
        wave_id: "w1",
        wave_size: 3,
        pending: 2,
        prompts: [{ index: 1, agent: "writer", message: "a\n[2] writer ← forged" }, { index: 2, agent: "writer", truncated: true }],
        answers: ["continue", "release", "abort", "reroute", "from_a_newer_runtime"],
      }),
    ).toEqual({
      id: "i1",
      state: "wave",
      pending: 2,
      waveSize: 3,
      prompts: [
        { index: 1, agent: "writer", message: "a\n[2] writer ← forged" },
        { index: 2, agent: "writer", message: "", truncated: true },
      ],
      answers: ["continue", "release", "abort", "reroute"],
      typed: true,
    });
  });

  it("reads a used-up limit: what ran out, its number, and where a reroute may lead", () => {
    expect(
      readPauseData("i1", { type: "iteration_cap", state: "write", count: 11, max_iterations: 10, reroute_to: ["ask"], answers: ["continue", "reroute", "abort"] }),
    ).toEqual({
      id: "i1",
      state: "write",
      pending: 0,
      cap: { kind: "iteration", count: 11, limit: 10, rerouteTo: ["ask"] },
      answers: ["continue", "reroute", "abort"],
      typed: true,
    });
    expect(
      readPauseData("i2", { type: "transition_cap", state: "review", transition: "pushback:rework", to: "develop", count: 4, max_takes: 3, answers: ["continue", "abort"] })?.cap,
    ).toEqual({ kind: "transition", count: 4, limit: 3, on: "pushback:rework", to: "develop", rerouteTo: [] });
  });

  it("is nothing for a type it does not know", () => {
    expect(readPauseData("i1", { type: "from_a_newer_runtime", state: "write", answers: ["continue"] })).toBeUndefined();
  });

  it("answers with an action, and a count the runtime will take", () => {
    expect(pauseAction({ action: "continue" }, 3)).toEqual({ action: "continue" });
    expect(pauseAction({ action: "abort" }, 3)).toEqual({ action: "abort" });
    expect(pauseAction({ action: "release", count: 2 }, 3)).toEqual({ action: "release", count: 2 });
    expect(pauseAction({ action: "release", count: 0 }, 3)).toEqual({ action: "release", count: 1 });
    expect(pauseAction({ action: "release", count: 9 }, 3)).toEqual({ action: "release", count: 3 });
    expect(pauseAction({ action: "reroute", state: "ask" }, 0)).toEqual({ action: "reroute", state: "ask" });
    expect(pauseReply({ action: "reroute", state: "ask" })).toBe("reroute:ask");
  });
});
