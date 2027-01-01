import { LoomcycleError, type AgentEvent, type LoomcycleClient } from "@loomcycle/client";
import { pauseAction, pauseReply, readPauseData, readPauseQuestion } from "../lib/breakpoints";
import { hookNamesOf } from "../lib/hooks";
import { readDecision } from "../lib/walkDecisions";
import { StaleReviewError } from "../types";
import type {
  ChannelInfo,
  DetachedRun,
  RunLine,
  SavedTeam,
  TeamDefDetail,
  TeamSummary,
  WorkflowDataLayer,
} from "../types";
import { getChunk, queryChunks, queryDocuments } from "./documents";
import { watchWalk } from "./walkWatch";

/** How often a run's lines may redraw its node at most. */
const LINES_COALESCE_MS = 250;
/** How many of a team's walks the canvas offers to turn to. */
const WALKS_LISTED = 50;

// The binding of @loomboard/workflow's injected data layer to
// @loomcycle/client.
//
// The canvas itself deliberately depends on no SDK (loomcycle's own web
// console will bind the same interface to its hand-rolled api.ts), so this
// adapter is where the two meet, and the main entry must never import it. It
// is thin on purpose: anything that looks like workflow logic belongs in the
// canvas's own lib/, not here.

/** Folds one run's event stream into lines. `@loomboard/chat` exports two that
 *  read a run as its chat does: `runLineFolder` and `runChatFolder`. */
export interface RunLineFolder {
  /** Fold one frame; the new lines when they changed, else undefined. */
  push(ev: AgentEvent): RunLine[] | undefined;
}

/** The errors this binding words itself. */
export interface WorkflowDataMessages {
  teamNotFound: (name: string) => string;
  teamNoActive: (name: string) => string;
  feedbackNeeded: string;
}

const englishMessages: WorkflowDataMessages = {
  teamNotFound: (name) => `team ${name} not found`,
  teamNoActive: (name) => `team ${name} has no active version`,
  feedbackNeeded: "feedback is needed to send a run back",
};

export interface WorkflowDataLayerOptions {
  /** The host's own wording; what is left out stays English. */
  messages?: Partial<WorkflowDataMessages>;
  /** A run's last few lines, for its node. Without it the layer has no
   *  `watchRunLines`, and a node shows none. */
  lineFolder?: (maxLines?: number) => RunLineFolder;
  /** A run's whole conversation. Without it the layer has neither
   *  `watchRunChat` nor `sendRunMessage`, and the canvas has no chat of its
   *  own. */
  chatFolder?: () => RunLineFolder;
}

/** Resolve a team's ACTIVE version.
 *
 *  The wire has no get-active-by-name: `/v1/_teamdef/names` carries
 *  `active_def_id`, and `op=get` fetches by def_id. Two calls, which is why
 *  the package declares this as its own method rather than making every host
 *  rediscover the sequence. */
async function getActiveTeamDef(client: LoomcycleClient, name: string, messages: WorkflowDataMessages): Promise<TeamDefDetail> {
  const { names } = await client.listTeams();
  const summary = (names ?? []).find((t) => t.name === name);
  if (!summary) throw new Error(messages.teamNotFound(name));
  if (!summary.active_def_id) {
    // Every version retired, or a name with no promoted pointer. Saying so
    // beats a confusing "not found" from op=get with an empty def_id.
    throw new Error(messages.teamNoActive(name));
  }
  return (await client.getTeamDef(summary.active_def_id)) as TeamDefDetail;
}

/** The round a `round_mismatch` body names, when it can be read. */
function roundOf(body: string | undefined): number | undefined {
  try {
    const round = (JSON.parse(body ?? "") as { round?: unknown }).round;
    return typeof round === "number" ? round : undefined;
  } catch {
    return undefined;
  }
}

export function workflowDataLayer(client: LoomcycleClient, options: WorkflowDataLayerOptions = {}): WorkflowDataLayer {
  const { lineFolder, chatFolder } = options;
  const messages: WorkflowDataMessages = { ...englishMessages, ...options.messages };
  // Resolved once per adapter, and only when a user-scoped publish needs it.
  // `subject` IS the user id: loomcycle's own self-access check is
  // `pathUserID == p.Subject`, and a session's UserID is compared to it the
  // same way — so this is the id the walk will read that channel at.
  let userId: string | undefined;
  const selfUserId = async () => {
    if (userId === undefined) userId = (await client.whoami()).subject;
    return userId;
  };
  // The pauses read as data, with how many runs each has pending: they take a
  // typed answer. A walk asks few questions, so nothing is removed.
  const typedPauses = new Map<string, number>();

  // One run's stream folded into lines, coalesced, until the returned function
  // is called.
  const follow = (
    runId: string,
    fold: RunLineFolder,
    onLines: (lines: RunLine[]) => void,
    onError?: (e: unknown) => void,
  ): (() => void) => {
      const ac = new AbortController();
      let pending: RunLine[] | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const flush = () => {
        timer = undefined;
        if (pending) onLines(pending);
        pending = undefined;
      };
      (async () => {
        for await (const ev of client.streamRunByID(runId, { signal: ac.signal })) {
          const lines = fold.push(ev);
          if (!lines) continue;
          pending = lines;
          timer ??= setTimeout(flush, LINES_COALESCE_MS);
        }
        if (timer) clearTimeout(timer);
        flush();
      })().catch((e) => {
        if (!ac.signal.aborted) onError?.(e);
      });
      return () => {
        ac.abort();
        if (timer) clearTimeout(timer);
      };
    };

  return {
    async listTeams(): Promise<TeamSummary[]> {
      // The server encodes "no teams" as a nil slice, so `names` is null
      // rather than [] — normalise it here so the canvas never has to.
      const { names } = await client.listTeams();
      return names ?? [];
    },

    getActiveTeamDef: (name) => getActiveTeamDef(client, name, messages),

    getTeamDef: (defId) => client.getTeamDef(defId) as Promise<TeamDefDetail>,

    createTeam: (name, definition) =>
      client.createTeam(name, definition as Record<string, unknown>) as Promise<SavedTeam>,

    forkTeam: (name, definition) =>
      client.forkTeam(name, definition as Record<string, unknown>) as Promise<SavedTeam>,

    // A fork leaves the new version inactive; the canvas promotes what it
    // saves, so "Save" means the team now runs this.
    promoteTeam: (defId) => client.promoteTeam(defId),

    // Decision models (loomcycle 1.107): which ones a call may name, and one
    // call. `decide` is a real, metered call; a refusal rejects with the
    // runtime's own code and text, which the canvas shows as they are.
    async listDecisionModels() {
      const { default: def, models } = await client.listDecisionModels();
      return (models ?? []).map((m) => ({
        name: m.name,
        default: m.name === def,
        served: m.model,
        limits: { maxQuestions: m.limits.max_questions, minOptions: m.limits.min_options, maxOptions: m.limits.max_options },
      }));
    },

    decide: (call) => client.decide(call as Parameters<typeof client.decide>[0]),

    // The pre-save check (loomcycle 1.105): the overlay is what the save sends.
    verifyTeam: (name, draft) =>
      client.verifyTeam(name, {
        overlay: draft.overlay as Record<string, unknown>,
        ...(draft.as ? { as: draft.as } : {}),
        ...(draft.parentDefId ? { parentDefId: draft.parentDefId } : {}),
      }),

    async listAgents(): Promise<string[]> {
      const { entries } = await client.listLibraryAgents();
      return (entries ?? [])
        .map((e) => e.name)
        .filter(Boolean)
        .sort();
    },

    // Always detached (RFC CZ decision C8). A runtime older than loomcycle
    // #1206 REJECTS mode:"detach" rather than running inline — that rejection
    // is how the canvas detects it, so it is deliberately NOT caught here.
    // Swallowing it and falling back to a blocking run would hand the canvas a
    // finished trace with no run id and no way to say why.
    runTeamDetached: async (target): Promise<DetachedRun> =>
      client.runTeam({ ...target, mode: "detach" }),

    // The stops of a live walk. A refusal is not caught: the canvas shows the
    // runtime's own text and keeps the set the walk still has.
    getBreakpoints: async (runId) => ({ armed: (await client.getRunBreakpoints(runId)).armed ?? [] }),
    setBreakpoints: async (runId, breakpoints) => ({
      armed: (await client.setRunBreakpoints(runId, breakpoints)).armed ?? [],
    }),

    // A pause is a question on the walk's own run, so every pending one is
    // looked through. Since loomcycle 1.192 it says what it is as data
    // (`walk_pause`), a used-up loop limit included; before that only its
    // text did, and only a breakpoint's is read.
    async readPause(runId) {
      const { interrupts } = await client.listRunInterrupts(runId, { status: "pending" });
      for (const i of interrupts ?? []) {
        // A question without a deadline carries Go's zero time.
        const expires = i.expires_at && !i.expires_at.startsWith("0001-") ? i.expires_at : undefined;
        const pause = i.walk_pause
          ? readPauseData(i.interrupt_id, i.walk_pause, expires)
          : readPauseQuestion(i.interrupt_id, i.question ?? "", expires);
        if (!pause) continue;
        if (pause.typed) typedPauses.set(pause.id, pause.pending);
        return pause;
      }
      return null;
    },
    // A typed action only for a pause that came as data: a runtime before
    // 1.192 does not read `action`, finds no answer, and aborts the walk.
    async answerPause(runId, pauseId, answer) {
      const pending = typedPauses.get(pauseId);
      await client.resolveInterrupt(
        runId,
        pauseId,
        pending === undefined ? { answer: pauseReply(answer) } : pauseAction(answer, pending),
      );
    },

    // The wire has two decisions: a reject WITH feedback sends the run back,
    // one without ends it. So blank feedback is refused here, or "send back"
    // would end the run.
    // The round, when the canvas read one, goes with the verdict: a run sent
    // back meanwhile is held at a later round, and the runtime refuses (409
    // `round_mismatch`) rather than rule on an answer nobody here has read.
    async reviewRun(runId, verdict) {
      const send = async (decision: "approve" | "reject", feedback?: string) => {
        const opts = { ...(feedback ? { feedback } : {}), ...(verdict.round === undefined ? {} : { round: verdict.round }) };
        try {
          if (Object.keys(opts).length) await client.reviewRun(runId, decision, opts);
          else await client.reviewRun(runId, decision);
        } catch (e) {
          if (e instanceof LoomcycleError && e.code === "round_mismatch") throw new StaleReviewError(e.message, roundOf(e.bodyText));
          throw e;
        }
      };
      if (verdict.action !== "sendBack") return send(verdict.action);
      const feedback = verdict.feedback.trim();
      if (!feedback) throw new Error(messages.feedbackNeeded);
      await send("reject", feedback);
    },
    // One member of a walk parks at the end of its turn, or is let go
    // (loomcycle 1.192). A runtime before it refuses `interactive` on a
    // member with 400, which reaches the canvas as it is.
    async holdRun(runId, hold) {
      await client.retuneRun(runId, { interactive: hold });
    },
    // The turn under way is cut off and the member parks now (RFC BH). Only
    // after `holdRun`: a run that is not interactive is refused (409), which
    // reaches the canvas as it is.
    async stopRunTurn(runId) {
      await client.cancelTurn(runId);
    },
    // What a held run waits on. A runtime before 1.192 does not say.
    async readHeldAnswer(runId) {
      const held = (await client.getRun(runId)).held_review;
      if (!held) return null;
      return { round: held.round, answer: held.answer ?? "", ...(held.expires_at ? { expiresAt: held.expires_at } : {}) };
    },

    // Hydrate from listWalkRuns, then stream the walk's transitions — under
    // the caller's own user, which is where a walk's runs are filed since
    // loomcycle 1.101 (gap G9; before it, every walk ran as `http-admin`).
    watchWalk: (walkRunId, onRows, onError) => watchWalk(client, selfUserId, walkRunId, onRows, onError),

    // What the walk's decision states answered (loomcycle 1.110): the
    // team_decision events on the walk's OWN run. The stream replays the run
    // from its start and then tails it, so this serves a walk that is running
    // and one that has ended alike.
    watchWalkDecisions(walkRunId, onDecision, onError) {
      const ac = new AbortController();
      (async () => {
        for await (const ev of client.streamRunByID(walkRunId, { signal: ac.signal })) {
          if (ev.type !== "team_decision") continue;
          const d = readDecision(ev.team_decision);
          if (d) onDecision(d);
        }
      })().catch((e) => {
        if (!ac.signal.aborted) onError?.(e);
      });
      return () => ac.abort();
    },

    // A member run's last few lines for its node (Run mode). The stream
    // replays the run from its start, then tails it until it ends; updates
    // are coalesced, since a replay — and a model streaming text — arrive in
    // bursts that would otherwise redraw the canvas per token.
    ...(lineFolder && {
      watchRunLines: (runId, onLines, onError) => follow(runId, lineFolder(), onLines, onError),
    }),

    // The caller's own walks of one team, newest first. A walk's own run is
    // named `team:<name>` (loomcycle teamWalkAgentPrefix); the listing has no
    // filter for it, so the caller's runs are read and narrowed here. Another
    // person's walk is not in it: a host that knows its run id opens it with
    // the canvas's `runId`.
    async listWalks(teamName) {
      const runs = await client.listUserAgents(await selfUserId(), { status: "all" });
      return runs
        .filter((r) => r.agent === `team:${teamName}`)
        .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))
        .slice(0, WALKS_LISTED)
        .map((r) => ({
          runId: r.run_id,
          status: r.status,
          ...(r.started_at ? { startedAt: r.started_at } : {}),
          ...(r.awaited_state ? { awaited: r.awaited_state } : {}),
        }));
    },

    // The version a walk runs is written on its own run when it starts. A walk
    // from before versions were recorded has none: null, never the current one.
    async readWalkTeam(runId) {
      const team = (await client.getRun(runId)).spec?.team;
      if (!team) return null;
      return { name: team.name, defId: team.def_id, ...(typeof team.version === "number" ? { version: team.version } : {}) };
    },

    // The canvas's own chat with a member: the run's whole conversation. The
    // stream replays a run from its start, the person's own turns included,
    // so a chat opened late shows everything.
    ...(chatFolder && {
      watchRunChat: (runId, onLines, onError) => follow(runId, chatFolder(), onLines, onError),

      // The message shows in the chat when the run's stream carries it;
      // nothing is added here. A run that has ended refuses it (404), which
      // the chat shows as it is.
      sendRunMessage: async (runId, text) => {
        await client.sendRunInput(runId, text);
      },
    }),

    // The counts are on the walk's own run. A runtime before 1.192 has none.
    async readWalkCounts(runId) {
      const p = (await client.getRun(runId)).team_progress;
      if (!p) return null;
      return {
        state: p.state,
        ...(p.iteration === undefined ? {} : { iteration: p.iteration }),
        ...(p.iteration_limit === undefined ? {} : { iterationLimit: p.iteration_limit }),
        ...(p.limit ? { limit: p.limit } : {}),
        takes: (p.takes ?? []).map((k) => ({ from: k.from, on: k.on, to: k.to, taken: k.taken, max: k.max_takes })),
      };
    },

    async readRun(runId) {
      const a = await client.getRun(runId);
      return {
        runId: a.run_id,
        status: a.status,
        finalText: a.result?.final_text,
        structured: a.result?.structured,
        terminal: a.result?.terminal,
        error: a.error ?? undefined,
        stopReason: a.stop_reason ?? undefined,
        startedAt: a.started_at,
        completedAt: a.completed_at ?? undefined,
        model: a.usage?.model,
        inputTokens: a.usage?.input_tokens,
        outputTokens: a.usage?.output_tokens,
      };
    },

    // A result that names a chunk: the team's own documents first (user
    // scope), then the tenant's. The scope found goes back with the chunk so
    // "Open in Documents" opens the same store.
    async readChunk(id) {
      for (const scope of ["user", "tenant"] as const) {
        try {
          const c = await getChunk(client, scope, id);
          return { id: c.id, title: c.title, body: c.body ?? "", documentId: c.document_id, scope };
        } catch (e) {
          if (scope === "tenant") throw e;
        }
      }
      throw new Error("unreachable");
    },

    async readRunPrompt(runId) {
      const p = await client.getRunPrompt(runId);
      const text = (blocks: { type: string; text?: string; media_type?: string }[]) =>
        blocks.map((b) => (b.type === "text" ? (b.text ?? "") : `[${b.type}${b.media_type ? ` ${b.media_type}` : ""}]`)).join("\n\n");
      return { system: text(p.system), input: text(p.input) };
    },

    // Peek, not subscribe: it never advances the cursor. The scope comes from
    // the channel's own declaration, exactly as publish takes it.
    async peekChannel(channel, { scope, max }) {
      const { messages } = await client.peekChannel(channel, {
        scope: scope as Parameters<typeof client.peekChannel>[1]["scope"],
        maxMessages: max,
        ...(scope === "user" ? { userId: await selfUserId() } : {}),
      });
      return (messages ?? []).map((m) => ({ id: m.id, publishedAt: m.published_at, value: m.value }));
    },

    // A team's own channels (loomcycle 1.108): listed and read by team and
    // local name. A user-scoped one is read at the caller's own user, which is
    // the runtime's default.
    async listTeamChannels(team): Promise<ChannelInfo[]> {
      const { channels } = await client.listTeamChannels(team);
      return (channels ?? []).map((c) => ({
        name: c.name,
        scope: c.scope,
        hold: c.hold,
        message_count: c.message_count,
        held_count: c.held_count,
        awaiting_hooks_count: c.awaiting_hooks_count,
      }));
    },

    // Deliver held messages (RFC EE item 2). A user-scoped channel is released
    // at the caller's own user, as it is published and peeked.
    async releaseChannel(channel, { scope, count }) {
      const r = await client.releaseChannel(channel, { scope, count, ...(scope === "user" ? { scope_id: await selfUserId() } : {}) });
      return { released: r.released_count, stillHeld: r.still_held };
    },
    async releaseTeamChannel(team, name, { count }) {
      const r = await client.releaseTeamChannel(team, name, { count });
      return { released: r.released_count, stillHeld: r.still_held };
    },

    async peekTeamChannel(team, name, { max }) {
      const { messages } = await client.peekTeamChannel(team, name, { maxMessages: max });
      return (messages ?? []).map((m) => ({ id: m.id, publishedAt: m.published_at, value: m.value }));
    },

    // A walk's run has no turns, so cancelTurn ENDS it and every run it
    // spawned (loomcycle #1341). Not caught: a 409 from an older runtime must
    // reach the canvas, which keeps the walk live and says why.
    async cancelWalk(runId, reason) {
      const { stopped } = await client.cancelTurn(runId, { reason });
      return { stopped };
    },

    async listChannels(): Promise<ChannelInfo[]> {
      const { channels } = await client.listChannels();
      return (channels ?? []).map((c) => ({
        name: c.name,
        scope: c.scope,
        hold: c.hold,
        // Names only, reduced here so an inline webhook's URL or headers
        // never reach the canvas at all.
        hooks: hookNamesOf(c.hooks),
        message_count: c.message_count,
        held_count: c.held_count,
        awaiting_hooks_count: c.awaiting_hooks_count,
        source: c.source,
      }));
    },

    // The Input node's pickers (x-loomcycle-picker): this binding's
    // Document wrappers, so the canvas itself stays SDK-free.
    listDocuments: async ({ scope, underPath }) =>
      (await queryDocuments(client, scope, underPath)).documents.map((d) => ({ id: d.document_id, title: d.title })),
    listChunks: async (documentId, { scope }) =>
      (await queryChunks(client, scope, documentId)).chunks.map((c) => ({
        id: c.id,
        title: c.title,
        position: c.position,
        parent_id: c.parent_id ?? null,
      })),

    // The canvas resolves `scope` from the channel's own declaration and hands
    // it here; this adapter only supplies what that scope requires. A
    // user-scoped channel is addressed per user on the wire
    // (/v1/users/{id}/channels/{name}/publish), so it needs the id too.
    publishChannel: async (channel, payload, { scope }) =>
      client.publishChannel(channel, {
        scope: scope as Parameters<typeof client.publishChannel>[1]["scope"],
        payload,
        ...(scope === "user" ? { userId: await selfUserId() } : {}),
      }),
  };
}
