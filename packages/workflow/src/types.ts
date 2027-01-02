// The package's public contract.
//
// WHY a WorkflowDataLayer instead of taking a LoomcycleClient: this component
// has two hosts with different plumbing — loomboard wires it to
// @loomcycle/client, while loomcycle's own web console wires it to that app's
// hand-rolled api.ts. Depending on the SDK would force one host to adopt the
// other's data layer and would pin this package to a client version it has no
// opinion about. Copying @loomcycle/def-fields' stance: presentational, plus a
// narrow injected interface.
//
// The shapes below are structural mirrors of the /v1/_teamdef wire, declared
// here rather than imported so the package stays SDK-free. They are
// deliberately loose where the wire is loose — `definition` really is
// arbitrary JSON, and pretending otherwise is what the passthrough model
// exists to avoid.

import type { ReactNode } from "react";
import type { WalkRunRow } from "./lib/runs";
import type { ChannelMessage } from "./lib/output";
import type { WorkflowMessagesOverride } from "./i18n";

/** One team's roll-up — GET /v1/_teamdef/names. */
export interface TeamSummary {
  name: string;
  version_count?: number;
  active_def_id?: string;
  latest_version?: number;
  last_updated?: string;
  active_retired?: boolean;
}

/** One stored version — TeamDef op=get. `definition` is the graph, verbatim. */
export interface TeamDefDetail {
  def_id: string;
  name: string;
  version: number;
  retired?: boolean;
  content_sha256?: string;
  definition: unknown;
}

/** One problem the runtime found in an unsaved team — TeamDef op=verify with
 *  an overlay (loomcycle 1.105). Mirrors the SDK's TeamIssue. */
export interface TeamCheckIssue {
  /** A wire enum that only grows; never switched on exhaustively. */
  kind: string;
  /** `refused`: a save would be refused, and `detail` is that refusal.
   *  `unrunnable`: it would be stored, but a walk could not run it.
   *  `advisory`: stops nothing. */
  severity: "refused" | "unrunnable" | "advisory" | (string & {});
  detail: string;
  /** JSON path of the value at fault, e.g. `states[2].handler.sink.channel`. */
  path?: string;
  /** The state the problem is in. */
  state?: string;
}

/** The runtime's answer about an unsaved team. Nothing was written. */
export interface TeamCheck {
  /** A create or fork with this overlay would be accepted. */
  valid: boolean;
  /** Valid, and a walk could run it. */
  runnable?: boolean;
  checked_as?: string;
  issues?: TeamCheckIssue[];
}

/** One decision model a call may name — GET /v1/_decide/models (loomcycle
 *  1.107). `limits` are the model's own: how many questions one call takes,
 *  and how many options a choice or levels a score. */
export interface DecisionModelInfo {
  name: string;
  /** The model a call gets when it names none. */
  default?: boolean;
  /** What the provider serves under that name, for display. */
  served?: string;
  limits?: { maxQuestions?: number; minOptions: number; maxOptions?: number };
}

/** What a decision call is asked: a JSON object, and typed questions about
 *  it. Mirrors the SDK's DecideRequest. */
export interface DecisionCall {
  model?: string;
  state: Record<string, unknown>;
  questions: Record<string, unknown>;
}

/** A decision model's answer. Mirrors the SDK's DecideResponse; each answer is
 *  the model's own and is read defensively (lib/decisionAnswer.ts). */
export interface DecisionCallAnswer {
  /** The name that answered, as the deployment lists it. */
  model?: string;
  provider?: string;
  served_model?: string;
  answers: Record<string, unknown>;
  usage?: { input_tokens?: number; output_tokens?: number };
}

/** What a release did: how many messages were delivered, and how many the
 *  channel still holds. */
export interface ReleaseOutcome {
  released: number;
  stillHeld: number;
}

/** One visit of a walk to a decision state, as the walk's own run records it
 *  (loomcycle 1.110, the `team_decision` event). */
export interface WalkDecision {
  /** The decision state's id. */
  state: string;
  /** The walk's ordinal of state visits at this one — the number a member run
   *  carries as its state visit. Two passes through one state are two visits. */
  visit: number;
  /** The transition taken: `conditional:<answer>`, or `success`. */
  edge: string;
  /** The state that transition leads to. */
  next: string;
  answer: DecisionCallAnswer;
}

/** The identifiers a create/fork returns. */
export interface SavedTeam {
  def_id: string;
  name: string;
  version: number;
}

/** One executed state in a walk trace — TeamDef op=run `steps[]`. */
export interface TeamRunStep {
  state?: string;
  handler?: string;
  agent?: string;
  edge?: string;
  next?: string;
  output?: string;
  [extra: string]: unknown;
}

/** What a DETACHED start returns — immediately, while the walk runs on.
 *
 *  RFC CZ decision C8: the canvas always detaches. A synchronous `op=run`
 *  reports nothing until the walk is over, which leaves no moment at which an
 *  operator can abort it, watch a wave, answer a pause or arm a breakpoint —
 *  and only the last of those is Debug. `run_id` is the handle all of them
 *  address. */
export interface DetachedRun {
  run_id: string;
  /** "running" for a walk just started. For one the key already held
   *  (`deduplicated`), whatever state that walk is in now. */
  status?: string;
  /** This start started nothing: its idempotency key was already held by
   *  the walk described here. */
  deduplicated?: boolean;
  name?: string;
  def_id?: string;
}

/** The result of a walk. `status` is "completed" or "iteration_cap"; the
 *  capped case names the state that tripped, which the canvas draws as the
 *  stall point rather than as a success path. */
export interface TeamRunResult {
  name?: string;
  def_id?: string;
  status?: string;
  final_state?: string;
  final_output?: string;
  capped_state?: string;
  max_iterations?: number;
  iteration_count?: number;
  steps?: TeamRunStep[];
  [extra: string]: unknown;
}

/** One declared channel, as the canvas needs to reason about it before
 *  publishing. Mirrors the fields of `/v1/channels` this surface uses.
 *
 *  `scope` matters more than it looks: a team walk resolves a channel at the
 *  scope the CHANNEL declares, not the caller's, and the runtime refuses an
 *  `agent`-scoped channel to a workflow outright — "a starter reads on the
 *  WALK's behalf, not as one agent". So the composer can tell an operator that
 *  a publish will never arrive, before they send it. */
export interface ChannelInfo {
  name: string;
  /** global | tenant | user | agent. */
  scope?: string;
  /** Publishes are stored but never delivered until released (ChannelDef.Hold). */
  hold?: boolean;
  /** Names of the channel's own `channel_publish` hooks (RFC DK D6). Each
   *  message is stored and delivered only if they release it. NAMES ONLY —
   *  never an inline webhook's URL or headers. */
  hooks?: string[];
  /** Everything stored, including the two counts below. */
  message_count?: number;
  /** Stored but invisible to readers until a release (Hold). */
  held_count?: number;
  /** Stored but invisible to readers until the channel's hooks decide. */
  awaiting_hooks_count?: number;
  source?: string;
}

/** What a publish reports back that changes what "sent" means. Mirrors the
 *  fields of the SDK's ChannelPublishResult the composer acts on. */
/** One run's outcome (RFC DI): what it answered and what it cost. */
export interface RunDetail {
  runId: string;
  status: string;
  /** The run's final answer, as text. Untrusted model output: render it as
   *  text, never as markup. */
  finalText?: string;
  /** The output_format result, when the run had one. */
  structured?: Record<string, unknown>;
  /** A walk's run only: the End (terminal) state it reached. Absent when the
   *  walk failed or was cancelled, and on every agent run. */
  terminal?: string;
  error?: string;
  stopReason?: string;
  startedAt?: string;
  completedAt?: string;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
}

/** The prompt a run was sent, flattened to text. An image block is noted by
 *  its media type rather than dropped silently. */
export interface RunPrompt {
  system: string;
  input: string;
}

export interface PublishOutcome {
  /** Stored, not delivered until the hold is released. */
  held?: boolean;
  /** Stored, delivered only if the channel's hooks release it. */
  awaiting_hooks?: boolean;
  /** How many of the oldest messages this write trimmed (max_messages). */
  dropped_oldest?: number;
}

/** A document as a picker lists it. */
export interface DocumentOption {
  id: string;
  title: string;
}

/** A chunk as a picker needs it. */
export interface ChunkRowLite {
  id: string;
  title: string;
  position: number;
  parent_id?: string | null;
}

/** One dispatch a paused wave has not started yet. */
export interface PausePrompt {
  /** Its place in the wave, from 0 — the number its run will carry. */
  index: number;
  agent: string;
  /** What fills the prompt's data slot, cut short by the runtime when long.
   *  Untrusted: render it as text, never as markup. */
  message: string;
  /** The runtime cut the message, or left it out because the prompts
   *  together are too large. */
  truncated?: boolean;
}

/** A walk waiting for a person before a state starts its runs: a starter's
 *  wave, or the members of an agent or parallel state. */
export interface WalkPause {
  /** What an answer is addressed to. A walk that pauses again asks again,
   *  under a new id. */
  id: string;
  state: string;
  /** How many of the wave have not started. */
  pending: number;
  /** The whole wave's width, the same at each pause of a staged release. */
  waveSize?: number;
  prompts?: PausePrompt[];
  /** The pending prompts as one text, when they could not be told apart. */
  text?: string;
  /** The answers this pause takes, when the runtime says (loomcycle 1.192).
   *  Before an agent or parallel state there is no `release`: its members
   *  start together. Absent: all three are offered. */
  answers?: PauseAnswer["action"][];
  /** Read from the runtime's data, not from the question's text. */
  typed?: boolean;
  /** Set when the walk waits on a used-up loop limit, not at a breakpoint:
   *  nothing is pending, and the answer says whether it goes round again. */
  cap?: PauseCap;
  /** When an unanswered pause aborts the walk. */
  expiresAt?: string;
}

/** A used-up loop limit a walk asks a person about (loomcycle 1.192, a walk
 *  started with `interrupt_on_cap`). */
export interface PauseCap {
  /** `iteration`: `state` would be entered once more than its limit.
   *  `transition`: the transition `on` out of `state` into `to` was selected
   *  once more than its limit. */
  kind: "iteration" | "transition";
  /** The entry or take that was refused, and the limit. */
  count?: number;
  limit?: number;
  on?: string;
  to?: string;
  /** The states a `reroute` may name. */
  rerouteTo: string[];
}

/** `release` starts the first `count` and pauses again with the rest.
 *  `reroute` answers a used-up limit only: the walk goes to `state`. */
export type PauseAnswer =
  | { action: "continue" }
  | { action: "release"; count: number }
  | { action: "reroute"; state: string }
  | { action: "abort" };

/** Loop limits for one walk in place of the definition's, each 1 to 1000
 *  (loomcycle 1.192, `limits` on a start). The wire's own shape. */
export interface RunLimits {
  /** The cap of every state without its own. */
  max_iterations?: number;
  states?: Record<string, number>;
  transitions?: { from: string; on: string; max_takes: number }[];
}

/** Where a walk's loops stand (loomcycle 1.192, `team_progress` of the walk's
 *  run): the state it last entered, which entry that was, and how much of each
 *  limited transition it has used. */
export interface WalkCounts {
  state: string;
  /** Which entry of `state` this is, and how many the walk may make. Absent
   *  at an end state. */
  iteration?: number;
  iterationLimit?: number;
  /** Set when a used-up limit sent the walk to `state`. */
  limit?: "state" | "transition";
  takes: { from: string; on: string; to: string; taken: number; max: number }[];
}

/** A person's ruling on a run held for review. `sendBack` gives it another
 *  turn with the feedback, after which it is held again; `reject` ends it.
 *
 *  `round` is the round of the answer the person read (`HeldAnswer.round`):
 *  with it the runtime refuses a verdict on an answer that has been sent back
 *  meanwhile (loomcycle 1.192). Absent: the verdict rules on whatever is held. */
export type ReviewVerdict = ({ action: "approve" } | { action: "sendBack"; feedback: string } | { action: "reject" }) & {
  round?: number;
};

/** The answer a run is held on (loomcycle 1.192, `held_review` of the run). */
export interface HeldAnswer {
  /** Counts the holds so far; sent back with the verdict. */
  round: number;
  /** Untrusted model output: render it as text, never as markup. Empty for a
   *  run that keeps no trace. */
  answer: string;
  /** When the hold ends as rejected if nobody rules. */
  expiresAt?: string;
}

/** A verdict was refused because it named a round the run is no longer held
 *  at: somebody else sent the answer back meanwhile. A host's `reviewRun`
 *  rejects with this, so the canvas can show the answer now held instead of a
 *  bare refusal. */
export class StaleReviewError extends Error {
  /** The round the run is held at now, when the runtime said. */
  readonly round?: number;
  constructor(message: string, round?: number) {
    super(message);
    this.name = "StaleReviewError";
    this.round = round;
  }
}

/** Everything the canvas needs from its host. Optional members degrade the UI
 *  rather than breaking it: no `listAgents` means the agent field is free text
 *  instead of a picker; no `runTeamDetached` hides the Run affordance. */
export interface WorkflowDataLayer {
  listTeams(): Promise<TeamSummary[]>;
  /** Resolve a team's ACTIVE version. Hosts that only have get-by-def_id can
   *  implement this as listTeams + getTeamDef. */
  getActiveTeamDef(name: string): Promise<TeamDefDetail>;
  getTeamDef(defId: string): Promise<TeamDefDetail>;
  createTeam(name: string, definition: unknown): Promise<SavedTeam>;
  /** Save an edited graph as a NEW version. The canvas always forks rather
   *  than mutating in place — a definition other runs may be using is not
   *  ours to overwrite. */
  forkTeam(name: string, definition: unknown): Promise<SavedTeam>;
  /** Make one version the team's ACTIVE one — what a run of the team by
   *  name executes. The canvas calls it after every save, because loomcycle's
   *  fork leaves the new version inactive. Optional: a host whose own
   *  `forkTeam` already promotes can leave it out. */
  promoteTeam?(defId: string): Promise<unknown>;
  /** Check an unsaved team with the runtime, writing nothing: `overlay` is
   *  exactly what createTeam / forkTeam would be sent. Optional — without it
   *  the canvas offers no Check, only its own findings. */
  verifyTeam?(
    name: string,
    draft: { overlay: unknown; as?: "create" | "fork"; parentDefId?: string },
  ): Promise<TeamCheck>;
  /** Agent names for the inspector's picker. */
  listAgents?(): Promise<string[]>;
  /** Start a walk DETACHED and return its handle at once (decision C8).
   *
   *  Deliberately the ONLY run entry point: a synchronous variant would be a
   *  second way to do the same thing whose result the canvas cannot act on.
   *
   *  A runtime older than loomcycle #1206 REFUSES `mode: "detach"` rather than
   *  running inline, which is what lets the canvas detect it without sniffing
   *  a version — the rejection is the signal, so hosts must let it through
   *  rather than falling back to a blocking run. */
  runTeamDetached?(target: {
    name?: string;
    defId?: string;
    input?: string;
    /** Values for the team's declared variables, for this walk only (RFC DV).
     *  Only those the person changed: a default is not repeated. */
    vars?: Record<string, string>;
    /** Makes the start safe to retry (loomcycle 1.109): a second start with
     *  the same key starts nothing and answers with the walk the first one
     *  started, marked `deduplicated`. The canvas sends one per start and the
     *  same one on a retry of it. A host on an older runtime may drop it. */
    idempotencyKey?: string;
    /** The stops this walk starts with, as `<state>:<phase>`
     *  (lib/breakpoints.ts). Absent when none is armed. An argument of the
     *  walk, never written to the definition. */
    breakpoints?: string[];
    /** Other loop limits for this walk only. Absent when none was changed. A
     *  runtime before loomcycle 1.192 does not know them. */
    limits?: RunLimits;
  }): Promise<DetachedRun>;

  /** Where a walk's loops stand, or null when the runtime does not say
   *  (before loomcycle 1.192, or before the walk has entered a state).
   *  Optional: without it the canvas shows limits and no counts. */
  readWalkCounts?(runId: string): Promise<WalkCounts | null>;

  /** The stops armed on a live walk, in the runtime's own canonical form.
   *  Read once when a walk appears: a start that was answered with an earlier
   *  walk may find other stops there than the ones it sent. */
  getBreakpoints?(runId: string): Promise<{ armed: string[] }>;
  /** Replace the stops of a live walk. `breakpoints` is the WHOLE set, not a
   *  change to it, and an empty one disarms everything. Resolves with the set
   *  the runtime now holds. A refusal changes nothing there and must reject:
   *  a stop that looked armed and never stopped anything is the worst outcome.
   *  Optional: without it the canvas shows no stop controls at all. */
  setBreakpoints?(runId: string, breakpoints: string[]): Promise<{ armed: string[] }>;
  /** What a paused walk is waiting on, or null when it waits on nothing the
   *  canvas can answer: the walk may be announced as paused a moment before
   *  its question can be read, or (before loomcycle 1.192) be asking about a
   *  used-up limit.
   *  lib/breakpoints.ts reads loomcycle's question: `readPauseData` from its
   *  `walk_pause` (1.192), `readPauseQuestion` from its text before that.
   *  Optional, with `answerPause`: without both a paused walk can only be
   *  aborted. */
  readPause?(runId: string): Promise<WalkPause | null>;
  /** Answer that pause. A refusal must reject: the walk is still waiting. */
  answerPause?(runId: string, pauseId: string, answer: PauseAnswer): Promise<void>;
  /** Rule on a run held for review. A refusal must reject: the run is still
   *  held. Optional: without it a held run is shown and cannot be ruled on. */
  reviewRun?(runId: string, verdict: ReviewVerdict): Promise<void>;
  /** The walks of one team the caller can see, newest first: for turning the
   *  canvas to another of them. Optional: without it the canvas shows only
   *  the walk it started or was given. */
  listWalks?(teamName: string): Promise<WalkSummary[]>;
  /** Which team version a walk runs. Null when the runtime did not record it.
   *  Optional: without it the canvas cannot say that the graph on screen is
   *  another version than the walk's. */
  readWalkTeam?(runId: string): Promise<WalkTeam | null>;
  /** Follow ONE member run's whole conversation, from its start, re-sent as
   *  it grows, until the returned function is called: the canvas's own chat
   *  with a member (MemberChat). Unlike `watchRunLines` nothing is cut: every
   *  turn, with its line breaks. Lines are untrusted text. Optional, and of
   *  use only together with `sendRunMessage`. */
  watchRunChat?(runId: string, onLines: (lines: RunLine[]) => void, onError?: (e: unknown) => void): () => void;
  /** Write to a live member run. A member stopped at the end of its turn
   *  (`holdRun`) answers and stops again; a working one reads the message
   *  after its current step. The message shows in the conversation when the
   *  run's own stream carries it. Rejects when the run is no longer live. */
  sendRunMessage?(runId: string, text: string): Promise<void>;
  /** Stop one member of a walk without ending it (loomcycle 1.192), or let it
   *  go. `hold: true`: the member parks at the end of its turn and waits for a
   *  message, and its walk waits with it; it is then `awaited: "input"` on its
   *  row. `hold: false`: a parked member finishes on its last answer and the
   *  walk goes on; one not parked yet no longer will be. Optional: without it
   *  a member can only be stopped with its whole walk. */
  holdRun?(runId: string, hold: boolean): Promise<void>;
  /** Cut off the turn a member asked to stop (`holdRun`) is in the middle of:
   *  the answer it is writing and the tool calls it started. The member then
   *  waits for a message, as at the end of a turn. Never given a walk's own
   *  run: that would end the walk. */
  stopRunTurn?(runId: string): Promise<void>;
  /** The answer a held run waits on, or null when the runtime does not say
   *  (before loomcycle 1.192) or the run is no longer held. Optional: without
   *  it a verdict is ruled from the run's conversation, and names no round. */
  readHeldAnswer?(runId: string): Promise<HeldAnswer | null>;

  /** The documents a form's document picker offers (`x-loomcycle-picker:
   *  {kind: "document"}`). Absent: the field is typed. */
  listDocuments?(opts: { scope: "user" | "tenant"; underPath?: string }): Promise<DocumentOption[]>;
  /** One document's chunks, for a chunk picker. Flat, with parent ids; the
   *  canvas orders and depth-limits them (lib/inputForm.ts chunkOptions). */
  listChunks?(documentId: string, opts: { scope: "user" | "tenant" }): Promise<ChunkRowLite[]>;

  /** Stop a live walk — running or parked — by its run id (RFC CZ C16).
   *
   *  `stopped: false` means the runtime found nothing in flight to stop: the
   *  walk had already ended. Hosts must let a refusal through rather than
   *  reporting success — an older runtime (before loomcycle #1341) answers a
   *  walk's cancel with 409, and the canvas has to say the walk is still going. */
  cancelWalk?(runId: string, reason: string): Promise<{ stopped: boolean }>;

  /** Follow one walk (RFC CZ M3): hydrate its runs, then stream their
   *  transitions, until the returned function is called. Rows may arrive in
   *  any order and repeat — lib/runs.ts `foldWalk` is built for that. The
   *  host reconnects on its own; `onError` only reports, it does not stop. */
  /** Follow ONE member run's conversation while it runs (Run mode's live
   *  lines on an agent node): the last few lines, re-sent as they change,
   *  until the returned function is called. */
  watchRunLines?(runId: string, onLines: (lines: RunLine[]) => void, onError?: (e: unknown) => void): () => void;

  watchWalk?(
    walkRunId: string,
    onRows: (rows: WalkRunRow[]) => void,
    onError?: (e: unknown) => void,
  ): () => void;

  /** Follow what one walk's decision states answered (loomcycle 1.110): each
   *  visit recorded on the walk's own run, from its start — so it works for a
   *  walk that has already ended — until the returned function is called. A
   *  visit may be delivered more than once; lib/walkDecisions.ts
   *  `foldDecision` keeps one per visit. Optional: without it a Decision node
   *  says only which way the walk went. */
  watchWalkDecisions?(
    walkRunId: string,
    onDecision: (decision: WalkDecision) => void,
    onError?: (e: unknown) => void,
  ): () => void;

  /** One run's outcome, read from the Run itself (RFC DI) — for a member
   *  row in the inspector and for the walk's own result. */
  readRun?(runId: string): Promise<RunDetail>;

  /** One Document chunk, by id — for a result that names the chunk a team
   *  wrote. Rejects when the caller cannot read it. */
  readChunk?(id: string): Promise<ChunkContent>;

  /** The exact prompt a run was sent (RFC DI `/prompt`), text blocks only. */
  readRunPrompt?(runId: string): Promise<RunPrompt>;

  /** Non-destructive read of a channel — never advances its cursor, so the
   *  canvas showing a team's output cannot take a message from the consumer
   *  it is for. `scope` is the channel's own declared scope, as for publish. */
  peekChannel?(channel: string, opts: { scope: string; max?: number }): Promise<ChannelMessage[]>;

  /** Declared channels, for the publish composer's pre-flight (C7). */
  /** The decision models a call may name. Optional, with `decide`: without
   *  them the canvas offers no way to try a decision's questions. */
  listDecisionModels?(): Promise<DecisionModelInfo[]>;
  /** Ask a decision model typed questions about a JSON object. A real call:
   *  it is charged to the caller and counts against its token budget. A
   *  refusal rejects with the runtime's own text. */
  decide?(call: DecisionCall): Promise<DecisionCallAnswer>;
  listChannels?(): Promise<ChannelInfo[]>;
  /** The SAVED team's own channels (`./name`, RFC DV), each under its local
   *  name (`journal`), with its counts (loomcycle 1.108). The runtime keeps
   *  these out of `listChannels`. Optional: without it the canvas shows no
   *  backlog for a team's own channel. */
  listTeamChannels?(team: string): Promise<ChannelInfo[]>;
  /** Read one of the team's own channels without consuming anything. `name`
   *  is the local name. Optional: without it the Output panel says the
   *  channel cannot be read from outside the team. */
  peekTeamChannel?(team: string, name: string, opts: { max?: number }): Promise<ChannelMessage[]>;

  /** Deliver the oldest `count` messages held on a channel to its readers
   *  (RFC EE item 2). `scope` is the channel's own declared scope, resolved by
   *  the canvas as for publish; a user-scoped channel is released at the
   *  caller's own user. Optional: without it a held channel shows its count
   *  and no action. */
  releaseChannel?(channel: string, opts: { scope: string; count: number }): Promise<ReleaseOutcome>;
  /** The same for one of the team's own channels (loomcycle 1.108). `name` is
   *  the local name. */
  releaseTeamChannel?(team: string, name: string, opts: { count: number }): Promise<ReleaseOutcome>;

  /** Publish one message to a channel — how an SDLC run actually starts.
   *
   *  `scope` is resolved by the CANVAS from the channel's own declaration and
   *  passed through, rather than left to the host to guess: publishing at the
   *  wrong scope succeeds and then never arrives, which is the worst failure
   *  shape available here. */
  publishChannel?(
    channel: string,
    payload: unknown,
    opts: { scope: string },
  ): Promise<PublishOutcome | void>;
}

export type CanvasMode = "edit" | "readonly";

export interface WorkflowCanvasProps {
  dataLayer: WorkflowDataLayer;
  /** Which team to open. `defId` pins a specific version; `teamName` follows
   *  the active pointer. */
  teamName?: string;
  defId?: string;
  /** A walk to show: one started elsewhere or earlier, by its run id. The
   *  canvas turns to it when this is set or changes, as if it had been started
   *  here, and follows it from then on. It should be a walk of the team the
   *  canvas shows; pin `defId` to the version it runs (`readWalkTeam`) to see
   *  the graph it is walking. */
  runId?: string;
  /** With neither `teamName` nor `defId`: the definition a NEW team starts
   *  from (see TEAM_TEMPLATES). It is created, under a name the operator
   *  gives, on its first save. Must be a stable reference. */
  template?: unknown;
  mode?: CanvasMode;
  /** Fired after a successful save, with the new version's identifiers. A
   *  save under a new name reports that name: the host opens it. */
  onSaved?: (saved: SavedTeam) => void;
  /** Palette default and light/dark. Defaults to the ancestor's data-theme. */
  theme?: "dark" | "light";
  className?: string;
  /** Run mode: the host's chat for one member run, shown on the right when a
   *  state that ran is selected, and opened by every "Chat" control: on a
   *  working member's card and in the runs list. The column carries the
   *  member's controls (stop at the end of the turn, stop now, let it go).
   *  A host renders the transcript, tool calls included, and the composer.
   *  Without it the Inspector shows, and "Chat" opens the canvas's own small
   *  text-only conversation where the data layer can read and write one. */
  renderRunChat?: (run: RunChatTarget) => ReactNode;
  /** Show a document in the host's Documents view — offered on a result that
   *  is a chunk. Without it the chunk is shown with no link. */
  onOpenDocument?: (target: DocumentTarget) => void;
  /** The canvas's language, as a BCP 47 tag ("ru", "uk-UA"). The package
   *  ships English, Russian and Ukrainian; another language shows English
   *  unless `messages` supplies it. Validation findings stay in English: they
   *  mirror the runtime's own messages. Default English. */
  locale?: string;
  /** Strings over the language's own, section by section. Pass a stable
   *  object: a new one rebuilds the canvas's text. */
  messages?: WorkflowMessagesOverride;
}

/** A Document chunk, as the result panel shows it. `scope` is the host's own
 *  word for where it found the chunk, handed back in DocumentTarget. */
export interface ChunkContent {
  id: string;
  title: string;
  /** Markdown source. Untrusted: render as text. */
  body: string;
  documentId: string;
  scope?: string;
}

/** What "Open in Documents" asks the host to show. */
export interface DocumentTarget {
  documentId: string;
  chunkId: string;
  scope?: string;
  title?: string;
}

/** One walk of a team, for picking it. */
export interface WalkSummary {
  runId: string;
  /** running | completed | failed | cancelled | … */
  status: string;
  startedAt?: string;
  /** What a running walk waits on, e.g. `interrupted` at a pause. */
  awaited?: string;
}

/** The team version a walk runs. */
export interface WalkTeam {
  name: string;
  defId: string;
  version?: number;
}

/** One line of a run's conversation, compact: a user turn, or one part of an
 *  assistant turn (its text, a tool it called, its thinking). */
export interface RunLine {
  role: "user" | "assistant";
  kind: "text" | "tool" | "thinking" | "notice";
  text: string;
}

/** The member run a host chat is opened on. */
export interface RunChatTarget {
  runId: string;
  agent: string;
  /** The state that started it. */
  state: string;
  /** Still running: a message reaches the agent mid-run. */
  live: boolean;
}
