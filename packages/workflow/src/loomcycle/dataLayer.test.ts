import { describe, expect, it, vi } from "vitest";
import { LoomcycleError, type LoomcycleClient } from "@loomcycle/client";
import { StaleReviewError } from "../types";
import { workflowDataLayer, type RunLineFolder } from "./dataLayer";

// The host's run and channel reads (RFC CZ M3b): the SDK → canvas mapping.

const client = (o: Record<string, unknown>) =>
  ({ whoami: vi.fn(async () => ({ subject: "u-self" })), ...o }) as unknown as LoomcycleClient;

/** A folder that joins a run's text; the real ones come from @loomboard/chat. */
const textFolder = (): RunLineFolder => {
  let text = "";
  return {
    push(ev) {
      if (ev.type !== "text") return undefined;
      text += ev.text;
      return [{ role: "assistant", kind: "text", text }];
    },
  };
};

describe("workflowDataLayer — run and channel reads", () => {
  it("readRun maps a run's result, the End a walk reached, and usage (RFC DI, G14)", async () => {
    const getRun = vi.fn(async () => ({
      run_id: "r1",
      status: "completed",
      result: { final_text: "chunk_9", structured: { chunk_id: "chunk_9" }, terminal: "done" },
      error: null,
      stop_reason: "end_turn",
      started_at: "2026-10-01T10:00:00Z",
      completed_at: "2026-10-01T10:01:00Z",
      usage: { model: "m", input_tokens: 12, output_tokens: 3 },
    }));
    const d = await workflowDataLayer(client({ getRun })).readRun!("r1");
    expect(getRun).toHaveBeenCalledWith("r1");
    expect(d).toMatchObject({
      runId: "r1",
      status: "completed",
      finalText: "chunk_9",
      structured: { chunk_id: "chunk_9" },
      terminal: "done",
      stopReason: "end_turn",
      model: "m",
      inputTokens: 12,
      outputTokens: 3,
    });
    expect(d.error).toBeUndefined();
  });

  it("watchRunLines follows one run's stream into its last lines, coalescing a burst into one update", async () => {
    const frames = [
      { type: "agent", run_id: "m1", session_id: "s1" },
      { type: "text", text: "Hel" },
      { type: "text", text: "lo" },
    ];
    const streamRunByID = vi.fn(async function* () {
      for (const f of frames) yield f;
    });
    const got: unknown[] = [];
    workflowDataLayer(client({ streamRunByID }), { lineFolder: textFolder }).watchRunLines!("m1", (lines) => got.push(lines));
    await vi.waitFor(() => expect(got.length).toBeGreaterThan(0));
    expect(streamRunByID).toHaveBeenCalledWith("m1", expect.objectContaining({ signal: expect.any(AbortSignal) }));
    // The two deltas arrived together: one update, with the whole text.
    expect(got).toEqual([[{ role: "assistant", kind: "text", text: "Hello" }]]);
  });

  it("watchRunChat follows the same stream into the run's whole conversation, and sendRunMessage writes to the run", async () => {
    const text = "one\ntwo " + "y".repeat(200);
    const streamRunByID = vi.fn(async function* () {
      yield { type: "agent", run_id: "m1", session_id: "s1" };
      yield { type: "text", text };
    });
    const sendRunInput = vi.fn(async () => ({ run_id: "m1", delivered: true }));
    const layer = workflowDataLayer(client({ streamRunByID, sendRunInput }), { chatFolder: textFolder });
    const got: unknown[] = [];
    layer.watchRunChat!("m1", (lines) => got.push(lines));
    await vi.waitFor(() => expect(got.length).toBeGreaterThan(0));
    expect(got.at(-1)).toEqual([{ role: "assistant", kind: "text", text }]);
    await layer.sendRunMessage!("m1", "use the new parser");
    expect(sendRunInput).toHaveBeenCalledWith("m1", "use the new parser");
  });

  it("leaves out the methods whose folder the host did not give, so the canvas hides those parts", () => {
    const has = (l: object) => ["watchRunLines", "watchRunChat", "sendRunMessage"].filter((m) => m in l);
    expect(has(workflowDataLayer(client({})))).toEqual([]);
    expect(has(workflowDataLayer(client({}), { lineFolder: textFolder }))).toEqual(["watchRunLines"]);
    expect(has(workflowDataLayer(client({}), { chatFolder: textFolder }))).toEqual(["watchRunChat", "sendRunMessage"]);
  });

  it("words its own errors in the host's strings, and in English where the host gives none", async () => {
    const listTeams = vi.fn(async () => ({ names: [{ name: "desk", active_def_id: "" }] }));
    const layer = workflowDataLayer(client({ listTeams }), { messages: { teamNotFound: (name) => `команда ${name} не найдена` } });
    await expect(layer.getActiveTeamDef("blog")).rejects.toThrow("команда blog не найдена");
    await expect(layer.getActiveTeamDef("desk")).rejects.toThrow("team desk has no active version");
  });

  it("lists the caller's own walks of one team, newest first, and reads the version a walk runs", async () => {
    const run = (run_id: string, agent: string, started_at: string, extra: object = {}) => ({ run_id, agent, started_at, status: "running", ...extra });
    const listUserAgents = vi.fn(async () => [
      run("w1", "team:blog", "2026-12-25T09:00:00Z", { status: "completed" }),
      run("m1", "writer", "2026-12-25T09:00:01Z"),
      run("w2", "team:blog", "2026-12-25T10:00:00Z", { awaited_state: "interrupted" }),
      run("w3", "team:blog-2", "2026-12-25T11:00:00Z"),
    ]);
    const getRun = vi.fn(async (id: string) => (id === "w2" ? { run_id: id, spec: { team: { name: "blog", def_id: "d7", version: 7 } } } : { run_id: id }));
    const layer = workflowDataLayer(client({ listUserAgents, getRun }));
    expect(await layer.listWalks!("blog")).toEqual([
      { runId: "w2", status: "running", startedAt: "2026-12-25T10:00:00Z", awaited: "interrupted" },
      { runId: "w1", status: "completed", startedAt: "2026-12-25T09:00:00Z" },
    ]);
    expect(listUserAgents).toHaveBeenCalledWith("u-self", { status: "all" });
    expect(await layer.readWalkTeam!("w2")).toEqual({ name: "blog", defId: "d7", version: 7 });
    expect(await layer.readWalkTeam!("w1")).toBeNull();
  });

  it("watchRunLines stops following when told to, and does not report the abort as an error", async () => {
    let signal: AbortSignal | undefined;
    const streamRunByID = vi.fn(async function* (_id: string, o: { signal: AbortSignal }) {
      signal = o.signal;
      yield { type: "text", text: "x" };
      await new Promise((_, reject) => o.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
    });
    const onError = vi.fn();
    const stop = workflowDataLayer(client({ streamRunByID }), { lineFolder: textFolder }).watchRunLines!("m1", () => undefined, onError);
    await vi.waitFor(() => expect(signal).toBeDefined());
    stop();
    expect(signal!.aborted).toBe(true);
    await new Promise((r) => setTimeout(r, 10));
    expect(onError).not.toHaveBeenCalled();
  });

  it("watchWalkDecisions reads the walk's own run for its decisions, and passes over every other event", async () => {
    const decision = { state: "triage", visit: 2, edge: "conditional:billing", next: "billing-desk", answer: { model: "decide", answers: { route: { type: "choice", choice: "billing" } } } };
    const streamRunByID = vi.fn(async function* () {
      yield { type: "agent", run_id: "r_walk" };
      yield { type: "team_decision", team_decision: decision };
      // Not a record: nothing is handed over for it.
      yield { type: "team_decision", team_decision: { state: "triage" } };
      yield { type: "done" };
    });
    const got: unknown[] = [];
    workflowDataLayer(client({ streamRunByID })).watchWalkDecisions!("r_walk", (d) => got.push(d));
    await vi.waitFor(() => expect(got.length).toBeGreaterThan(0));
    expect(streamRunByID).toHaveBeenCalledWith("r_walk", expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(got).toEqual([decision]);
  });

  it("releaseChannel releases a user-scoped channel at the caller's own user, and maps the counts", async () => {
    const releaseChannel = vi.fn(async () => ({ channel: "inbox", released: ["m1"], released_count: 1, still_held: 4 }));
    const layer = workflowDataLayer(client({ releaseChannel }));
    expect(await layer.releaseChannel!("inbox", { scope: "user", count: 1 })).toEqual({ released: 1, stillHeld: 4 });
    expect(releaseChannel).toHaveBeenCalledWith("inbox", { scope: "user", count: 1, scope_id: "u-self" });
    await layer.releaseChannel!("inbox", { scope: "tenant", count: 5 });
    expect(releaseChannel).toHaveBeenLastCalledWith("inbox", { scope: "tenant", count: 5 });
  });

  it("releaseTeamChannel releases a team's own channel by its local name", async () => {
    const releaseTeamChannel = vi.fn(async () => ({ team: "desk", name: "journal", released: [], released_count: 0, still_held: 0 }));
    const out = await workflowDataLayer(client({ releaseTeamChannel })).releaseTeamChannel!("desk", "journal", { count: 3 });
    expect(releaseTeamChannel).toHaveBeenCalledWith("desk", "journal", { count: 3 });
    expect(out).toEqual({ released: 0, stillHeld: 0 });
  });

  it("readChunk finds a chunk in the user's documents, else the tenant's, and says which", async () => {
    const document = vi.fn(async (input: { scope: string; id: string }) => {
      if (input.scope === "user") throw new Error("not found");
      return { id: input.id, title: "T", body: "B", document_id: "d1", position: 0 };
    });
    const c = await workflowDataLayer(client({ document })).readChunk!("c1");
    expect(c).toEqual({ id: "c1", title: "T", body: "B", documentId: "d1", scope: "tenant" });
    expect(document.mock.calls.map((x) => x[0].scope)).toEqual(["user", "tenant"]);
  });

  it("readRunPrompt flattens text blocks and NAMES an image rather than dropping it", async () => {
    const getRunPrompt = vi.fn(async () => ({
      run_id: "r1",
      system: [{ type: "text", text: "A" }, { type: "text", text: "B" }],
      input: [{ type: "text", text: "Q" }, { type: "image", media_type: "image/png" }],
    }));
    const p = await workflowDataLayer(client({ getRunPrompt })).readRunPrompt!("r1");
    expect(p.system).toBe("A\n\nB");
    expect(p.input).toBe("Q\n\n[image image/png]");
  });

  it("peekChannel passes the channel's declared scope, and the caller's id for a user channel", async () => {
    const peekChannel = vi.fn(async () => ({
      channel: "out",
      messages: [{ id: "m1", value: { output: "x" }, published_at: "2026-10-01T10:00:00Z" }],
    }));
    const layer = workflowDataLayer(client({ peekChannel }));
    const msgs = await layer.peekChannel!("out", { scope: "user", max: 50 });
    expect(peekChannel).toHaveBeenCalledWith("out", { scope: "user", maxMessages: 50, userId: "u-self" });
    expect(msgs).toEqual([{ id: "m1", publishedAt: "2026-10-01T10:00:00Z", value: { output: "x" } }]);

    await layer.peekChannel!("out", { scope: "global" });
    expect(peekChannel).toHaveBeenLastCalledWith("out", { scope: "global", maxMessages: undefined });
  });

  it("lists documents and chunks for the Input node's pickers through the Document tool", async () => {
    const document = vi.fn(async (input: { op: string }) =>
      input.op === "query_documents"
        ? { documents: [{ document_id: "doc1", title: "PC Parts Catalog", root_chunk_id: "root" }] }
        : { chunks: [{ id: "c1", document_id: "doc1", title: "Ryzen", position: 0, revision: 1, parent_id: "root" }] },
    );
    const layer = workflowDataLayer(client({ document }));
    expect(await layer.listDocuments!({ scope: "user", underPath: "/loomboard/tests" })).toEqual([{ id: "doc1", title: "PC Parts Catalog" }]);
    expect(document).toHaveBeenLastCalledWith({ op: "query_documents", scope: "user", under_path: "/loomboard/tests" });
    expect(await layer.listChunks!("doc1", { scope: "user" })).toEqual([{ id: "c1", title: "Ryzen", position: 0, parent_id: "root" }]);
    expect(document).toHaveBeenLastCalledWith({ op: "query_chunks", scope: "user", document_id: "doc1" });
  });
});

describe("workflowDataLayer — stops, pauses and reviews", () => {
  it("passes a start's stops through, detached", async () => {
    const runTeam = vi.fn(async () => ({ run_id: "r1", status: "running" }));
    await workflowDataLayer(client({ runTeam })).runTeamDetached!({ defId: "d1", breakpoints: ["wave:before_dispatch"] });
    expect(runTeam).toHaveBeenCalledWith({ defId: "d1", breakpoints: ["wave:before_dispatch"], mode: "detach" });
  });

  it("sends the whole set and returns the runtime's, and lets a refusal through", async () => {
    const setRunBreakpoints = vi.fn(async () => ({ run_id: "r1", armed: ["wave:before_dispatch"], review_ttl_seconds: 0 }));
    expect(await workflowDataLayer(client({ setRunBreakpoints })).setBreakpoints!("r1", ["wave"])).toEqual({ armed: ["wave:before_dispatch"] });
    expect(setRunBreakpoints).toHaveBeenCalledWith("r1", ["wave"]);
    const refused = vi.fn(async () => Promise.reject(new Error("invalid_breakpoint")));
    await expect(workflowDataLayer(client({ setRunBreakpoints: refused })).setBreakpoints!("r1", ["x"])).rejects.toThrow("invalid_breakpoint");
  });

  it("finds the breakpoint among a walk's pending questions, and drops Go's zero deadline", async () => {
    const ask = {
      interrupt_id: "i2",
      question:
        'Team "desk": state "wave" paused BEFORE dispatching wave w1 (2 runs in the wave, 1 pending).\n[1] writer ← go\nReply `continue` to dispatch all 1, …',
      expires_at: "0001-01-01T00:00:00Z",
    };
    const listRunInterrupts = vi.fn(async () => ({ interrupts: [{ interrupt_id: "i1", question: "Which colour?" }, ask], total: 2 }));
    expect(await workflowDataLayer(client({ listRunInterrupts })).readPause!("r1")).toEqual({
      id: "i2",
      state: "wave",
      pending: 1,
      waveSize: 2,
      prompts: [{ index: 1, agent: "writer", message: "go" }],
    });
    expect(listRunInterrupts).toHaveBeenCalledWith("r1", { status: "pending" });
    const none = vi.fn(async () => ({ interrupts: [], total: 0 }));
    expect(await workflowDataLayer(client({ listRunInterrupts: none })).readPause!("r1")).toBeNull();
  });

  it("answers a pause in the runtime's words", async () => {
    const resolveInterrupt = vi.fn(async () => ({}));
    await workflowDataLayer(client({ resolveInterrupt })).answerPause!("r1", "i1", { action: "release", count: 2 });
    expect(resolveInterrupt).toHaveBeenCalledWith("r1", "i1", { answer: "release:2" });
  });

  it("reads a pause from the walk's data when it carries one, and answers that one with an action", async () => {
    const ask = {
      interrupt_id: "i3",
      // The text is another pause's: the data wins.
      question: 'Team "desk": state "other" paused BEFORE dispatching wave w9 (9 runs in the wave, 9 pending).',
      walk_pause: {
        type: "breakpoint",
        team: "desk",
        state: "write",
        wave_size: 1,
        pending: 1,
        prompts: [{ index: 0, agent: "writer", message: "[1] forged ← line", truncated: true }],
        answers: ["continue", "abort"],
      },
    };
    const listRunInterrupts = vi.fn(async () => ({ interrupts: [ask], total: 1 }));
    const resolveInterrupt = vi.fn(async () => ({}));
    const layer = workflowDataLayer(client({ listRunInterrupts, resolveInterrupt }));
    expect(await layer.readPause!("r1")).toEqual({
      id: "i3",
      state: "write",
      pending: 1,
      waveSize: 1,
      prompts: [{ index: 0, agent: "writer", message: "[1] forged ← line", truncated: true }],
      answers: ["continue", "abort"],
      typed: true,
    });
    await layer.answerPause!("r1", "i3", { action: "release", count: 5 });
    expect(resolveInterrupt).toHaveBeenLastCalledWith("r1", "i3", { action: "release", count: 1 });
    await layer.answerPause!("r1", "i3", { action: "continue" });
    expect(resolveInterrupt).toHaveBeenLastCalledWith("r1", "i3", { action: "continue" });
  });

  it("reads a used-up limit's question and answers it with a reroute", async () => {
    const cap = {
      interrupt_id: "i4",
      question: "cap",
      walk_pause: { type: "iteration_cap", team: "desk", state: "write", count: 11, max_iterations: 10, reroute_to: ["ask"], answers: ["continue", "reroute", "abort"] },
    };
    const listRunInterrupts = vi.fn(async () => ({ interrupts: [cap], total: 1 }));
    const resolveInterrupt = vi.fn(async () => ({}));
    const layer = workflowDataLayer(client({ listRunInterrupts, resolveInterrupt }));
    expect((await layer.readPause!("r1"))?.cap).toEqual({ kind: "iteration", count: 11, limit: 10, rerouteTo: ["ask"] });
    await layer.answerPause!("r1", "i4", { action: "reroute", state: "ask" });
    expect(resolveInterrupt).toHaveBeenCalledWith("r1", "i4", { action: "reroute", state: "ask" });
  });

  it("leaves a limit's question alone when it comes as text only: its answers mean something else", async () => {
    const cap = { interrupt_id: "i5", question: 'Team "desk": state "write" reached its iteration cap.' };
    const listRunInterrupts = vi.fn(async () => ({ interrupts: [cap], total: 1 }));
    expect(await workflowDataLayer(client({ listRunInterrupts })).readPause!("r1")).toBeNull();
  });

  it("reads a walk's counts from its own run, and says nothing on a runtime that has none", async () => {
    const getRun = vi.fn(async () => ({
      run_id: "r1",
      status: "running",
      team_progress: { state: "develop", visit: 3, iteration: 2, iteration_limit: 4, takes: [{ from: "review", on: "pushback:rework", to: "develop", taken: 1, max_takes: 3 }] },
    }));
    expect(await workflowDataLayer(client({ getRun })).readWalkCounts!("r1")).toEqual({
      state: "develop",
      iteration: 2,
      iterationLimit: 4,
      takes: [{ from: "review", on: "pushback:rework", to: "develop", taken: 1, max: 3 }],
    });
    const old = vi.fn(async () => ({ run_id: "r1", status: "running" }));
    expect(await workflowDataLayer(client({ getRun: old })).readWalkCounts!("r1")).toBeNull();
  });

  it("passes a start's limits through to the runtime", async () => {
    const runTeam = vi.fn(async () => ({ run_id: "r1", status: "running" }));
    await workflowDataLayer(client({ runTeam })).runTeamDetached!({ defId: "d1", limits: { states: { develop: 4 } } });
    expect(runTeam).toHaveBeenCalledWith({ defId: "d1", limits: { states: { develop: 4 } }, mode: "detach" });
  });

  it("stops a member and lets it go by retuning it, without a message and without cancelling", async () => {
    const retuneRun = vi.fn(async () => ({}));
    const cancelTurn = vi.fn();
    const layer = workflowDataLayer(client({ retuneRun, cancelTurn }));
    await layer.holdRun!("m1", true);
    await layer.holdRun!("m1", false);
    expect(retuneRun.mock.calls).toEqual([["m1", { interactive: true }], ["m1", { interactive: false }]]);
    expect(cancelTurn).not.toHaveBeenCalled();
  });

  it("cuts a member's turn off by cancelling the turn, not the run", async () => {
    const cancelTurn = vi.fn(async () => ({ run_id: "m1", stopped: true, parked: true }));
    const cancelAgent = vi.fn();
    await workflowDataLayer(client({ cancelTurn, cancelAgent })).stopRunTurn!("m1");
    expect(cancelTurn.mock.calls).toEqual([["m1"]]);
    expect(cancelAgent).not.toHaveBeenCalled();
  });

  it("reads what a run is held on, and sends its round with the verdict", async () => {
    const getRun = vi.fn(async () => ({ run_id: "m1", status: "running", held_review: { round: 2, answer: "draft two", expires_at: "2026-12-26T00:00:00Z" } }));
    const reviewRun = vi.fn(async () => ({}));
    const layer = workflowDataLayer(client({ getRun, reviewRun }));
    expect(await layer.readHeldAnswer!("m1")).toEqual({ round: 2, answer: "draft two", expiresAt: "2026-12-26T00:00:00Z" });
    await layer.reviewRun!("m1", { action: "approve", round: 2 });
    await layer.reviewRun!("m1", { action: "sendBack", feedback: "shorter", round: 2 });
    expect(reviewRun.mock.calls).toEqual([["m1", "approve", { round: 2 }], ["m1", "reject", { feedback: "shorter", round: 2 }]]);
    const none = vi.fn(async () => ({ run_id: "m1", status: "running" }));
    expect(await workflowDataLayer(client({ getRun: none })).readHeldAnswer!("m1")).toBeNull();
  });

  it("says a verdict came too late when the run is held at another round, and passes other refusals through", async () => {
    const stale = vi.fn(async () =>
      Promise.reject(new LoomcycleError("409 round_mismatch", { status: 409, code: "round_mismatch", bodyText: '{"code":"round_mismatch","round":3}' })),
    );
    const err = await workflowDataLayer(client({ reviewRun: stale })).reviewRun!("m1", { action: "approve", round: 2 }).catch((e) => e);
    expect(err).toBeInstanceOf(StaleReviewError);
    expect((err as StaleReviewError).round).toBe(3);
    const notHeld = vi.fn(async () => Promise.reject(new LoomcycleError("409 not_held", { status: 409, code: "not_held" })));
    const other = await workflowDataLayer(client({ reviewRun: notHeld })).reviewRun!("m1", { action: "approve" }).catch((e) => e);
    expect(other).not.toBeInstanceOf(StaleReviewError);
  });

  it("sends a run back as a reject with feedback, and refuses blank feedback, which would end the run", async () => {
    const reviewRun = vi.fn(async () => ({}));
    const layer = workflowDataLayer(client({ reviewRun }));
    await layer.reviewRun!("m1", { action: "approve" });
    await layer.reviewRun!("m1", { action: "reject" });
    await layer.reviewRun!("m1", { action: "sendBack", feedback: " shorter " });
    expect(reviewRun.mock.calls).toEqual([["m1", "approve"], ["m1", "reject"], ["m1", "reject", { feedback: "shorter" }]]);
    await expect(layer.reviewRun!("m1", { action: "sendBack", feedback: "  " })).rejects.toThrow();
    expect(reviewRun).toHaveBeenCalledTimes(3);
  });
});
