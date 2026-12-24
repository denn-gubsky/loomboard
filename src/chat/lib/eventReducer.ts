import type { TranscriptResponse } from "@loomcycle/client";
import { inboxFileFrom, type InboxFile } from "./inboxFiles";
import {
  accumulateUsage,
  emptyMetrics,
  formatCount,
  type TokenMetrics,
} from "./metrics";
import {
  describeFallback,
  describeDistill,
  describeContextExhausted,
  describeDistillDeclined,
  describeInert,
  describeLimit,
  describeOverride,
  shouldPostOverride,
  transcriptToEvents,
  type ChatEvent,
  type InterruptionInfo,
} from "./events";
import type { SentAttachment } from "./attachments";
import { deliveryFrom, type ChannelDelivery } from "./channelDelivery";
import { en, type ChatMessages } from "../i18n/en";

// ---- View model ----

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
  /** Tool output, once the matching tool_result arrives. */
  result?: string;
  isError?: boolean;
  /** The turn ended with no result for this call: it is not running. */
  stopped?: boolean;
}

// An assistant turn is an ordered list of parts so text, thinking, and tool
// calls render in the order they streamed (interleaving matters: "let me
// search" → [tool] → "found it").
export type MessagePart =
  | { type: "text"; text: string }
  // durationMs is set once the reasoning phase ends (Open-WebUI-style
  // "Thought for N s"); undefined while still thinking.
  | { type: "thinking"; text: string; durationMs?: number }
  | { type: "tool"; call: ToolCall }
  // Inline runtime notice (provider fallback, token-budget crossing) shown
  // where it happened. "error" = a hard stop (e.g. hard token budget reached).
  | { type: "notice"; level: "warn" | "info" | "error"; text: string }
  // A page the run exposed from its workspace (RFC GW §5.3), shown where the
  // agent published it.
  | { type: "surface"; surface: SurfaceItem }
  // A file a tool kept in the run's inbox (`file_captured`), to download.
  | { type: "file"; file: InboxFile };

/** A workspace page as the chat shows it. Folded from `surface` (opened, or
 *  updated when the same id comes again) and `surface_closed`. Holds no
 *  credential: the page is opened with the caller's own one. */
export interface SurfaceItem {
  exposureId: string;
  title?: string;
  /** `panel` asks to be shown beside the chat; anything else is a page shown
   *  in the message. */
  kind: "page" | "panel";
  workspace?: string;
  basePath?: string;
  /** The idle deadline when last told (RFC 3339). */
  expiresAt?: string;
  state: "live" | "closed";
  /** `unexposed`, `released`, `idle` or `lost`, once closed. */
  closedReason?: string;
  /** A FluidUI surface (RFC HM): its shell speaks the host channel. */
  fluid?: boolean;
  /** Its workspace is lost but the page was kept (`workspace_lost` with
   *  `page_kept`): still live, unusable until `workspace_ready`. */
  paused?: boolean;
  /** A persistent surface whose run ended (`surface_parked`, RFC IH §6.13):
   *  still served as last drawn, and a member's actions wait for the next
   *  run of its agent. Still live. */
  parked?: boolean;
}

export interface UserMessage {
  role: "user";
  text: string;
  /** Attachments shown with the message (live send only; transcript reload
   *  rebuilds text but not thumbnails). */
  attachments?: SentAttachment[];
}

export interface AssistantMessage {
  role: "assistant";
  parts: MessagePart[];
  status: "streaming" | "done" | "error";
  stopReason?: string;
  error?: string;
}

/** Messages the run took from channels it listens to (RFC HL): what a
 *  workspace's program or the runtime sent, shown where it entered the
 *  conversation. Never the user's message, and never rendered as Markdown. */
export interface ChannelMessage {
  role: "channel";
  deliveries: ChannelDelivery[];
}

export type ChatMessage = UserMessage | AssistantMessage | ChannelMessage;

export interface ChatState {
  messages: ChatMessage[];
  metrics: TokenMetrics;
  pendingInterrupt: InterruptionInfo | null;
  /** True when the run has parked at end_turn (interactive, ready for input). */
  awaitingInput: boolean;
  /** What the runtime expects the user to type next (loomcycle RFC IS), while
   *  the run is parked. Shown, never sent by itself; any later event makes it
   *  stale. A new object per suggestion, so the same words can be told apart. */
  suggestion: { text: string } | null;
  /** The provider/model actually serving the run, from usage events. This is the
   *  truth a config override is checked against — it reflects any fallback. */
  servingModel: string | null;
  servingProvider: string | null;
  runId: string | null;
  sessionId: string | null;
}

export const initialChatState: ChatState = {
  messages: [],
  metrics: emptyMetrics,
  pendingInterrupt: null,
  awaitingInput: false,
  suggestion: null,
  servingModel: null,
  servingProvider: null,
  runId: null,
  sessionId: null,
};

export type ChatAction =
  | { kind: "event"; event: ChatEvent }
  | { kind: "user"; text: string; attachments?: SentAttachment[] }
  | { kind: "thinkingDuration"; ms: number }
  | { kind: "clearInterrupt" }
  | { kind: "turnStopped" }
  | { kind: "compacted"; before: number; after: number }
  | { kind: "reset"; seed?: Partial<ChatState> };

// ---- Pure helpers over the message list ----

function openAssistant(messages: ChatMessage[]): AssistantMessage | null {
  const last = messages[messages.length - 1];
  return last && last.role === "assistant" && last.status === "streaming"
    ? last
    : null;
}

/** Apply `update` to the open (streaming) assistant message, creating a fresh
 *  one if none is open. The open message is always the last element. */
function updateOpenAssistant(
  messages: ChatMessage[],
  update: (m: AssistantMessage) => AssistantMessage,
): ChatMessage[] {
  const open = openAssistant(messages);
  if (open) {
    const next = messages.slice();
    next[next.length - 1] = update(open);
    return next;
  }
  const fresh: AssistantMessage = { role: "assistant", parts: [], status: "streaming" };
  return [...messages, update(fresh)];
}

/** Post a notice into the transcript, whether or not a turn is streaming.
 *
 *  Neither existing pattern is right for an event that can arrive at either
 *  moment. `updateOpenAssistant` alone (what `limit` and `provider_fallback` do)
 *  FABRICATES a streaming bubble when nothing is open, and nothing ever closes
 *  it. An unconditional `closeOpen` + append (what `compacted` does) is wrong the
 *  other way: it would end a turn that is still generating. So: join the open
 *  turn when there is one, and stand alone when there is not. */
function postNotice(
  messages: ChatMessage[],
  level: "warn" | "info" | "error",
  text: string,
): ChatMessage[] {
  return postPart(messages, { type: "notice", level, text });
}

/** postNotice's placement rule for any part: join the open turn, else stand
 *  alone as a finished message. */
function postPart(messages: ChatMessage[], part: MessagePart): ChatMessage[] {
  if (openAssistant(messages)) {
    return updateOpenAssistant(messages, (m) => ({ ...m, parts: [...m.parts, part] }));
  }
  return [...messages, { role: "assistant", status: "done", parts: [part] }];
}

/** Replace the surface part for `exposureId`, wherever it is. A page's close
 *  usually lands turns after its open (an idle sweep, the run's end), so the
 *  search covers the whole transcript, newest first. Null when there is none. */
function mapSurface(
  messages: ChatMessage[],
  exposureId: string,
  update: (s: SurfaceItem) => SurfaceItem,
): ChatMessage[] | null {
  for (let mi = messages.length - 1; mi >= 0; mi--) {
    const m = messages[mi];
    if (m.role !== "assistant") continue;
    const pi = m.parts.findIndex((p) => p.type === "surface" && p.surface.exposureId === exposureId);
    if (pi < 0) continue;
    const part = m.parts[pi] as Extract<MessagePart, { type: "surface" }>;
    const parts = m.parts.slice();
    parts[pi] = { type: "surface", surface: update(part.surface) };
    const next = messages.slice();
    next[mi] = { ...m, parts };
    return next;
  }
  return null;
}

type SurfacePayload = NonNullable<ChatEvent["surface"]>;

function openSurface(messages: ChatMessage[], info: SurfacePayload): ChatMessage[] {
  const fields = {
    ...(info.title !== undefined && { title: info.title }),
    ...(info.workspace !== undefined && { workspace: info.workspace }),
    ...(info.base_path !== undefined && { basePath: info.base_path }),
    ...(info.expires_at !== undefined && { expiresAt: info.expires_at }),
    // `fluid: 1` marks a FluidUI surface (RFC HM §3).
    ...(info.fluid === 1 && { fluid: true }),
  };
  // The same id again is an update (a new deadline, RFC HI). A close is final,
  // so an update never reopens a closed page.
  // A run that adopted a parked surface draws it again (RFC IH §6.13.3).
  const updated = mapSurface(messages, info.exposure_id, ({ parked: _was, ...s }) => ({ ...s, ...fields }));
  if (updated) return updated;
  return postPart(messages, {
    type: "surface",
    surface: {
      exposureId: info.exposure_id,
      kind: info.kind === "panel" ? "panel" : "page",
      state: "live",
      ...fields,
    },
  });
}

function closeSurface(messages: ChatMessage[], info: SurfacePayload): ChatMessage[] {
  // A close for a page this chat never saw (a sub-agent's, or one opened
  // before a transcript's window) has nothing to mark.
  return (
    mapSurface(messages, info.exposure_id, ({ parked: _was, ...s }) => ({
      ...s,
      state: "closed",
      ...(info.reason !== undefined && { closedReason: info.reason }),
    })) ?? messages
  );
}

type WorkspaceStatePayload = NonNullable<ChatEvent["workspace_state"]>;

/** Pause or resume the live pages a `workspace_lost` / `workspace_ready`
 *  lists. A lost page that was not kept is left alone: its `surface_closed`
 *  (reason `lost`) closes it. A closed page stays closed. */
function setPagesPaused(
  messages: ChatMessage[],
  info: WorkspaceStatePayload,
  paused: boolean,
): ChatMessage[] {
  let out = messages;
  for (const s of info.surfaces ?? []) {
    if (!s.exposure_id || (paused && !s.page_kept)) continue;
    out =
      mapSurface(out, s.exposure_id, (item) => {
        if (item.state !== "live") return item;
        if (paused) return { ...item, paused: true };
        const { paused: _was, ...rest } = item;
        return rest;
      }) ?? out;
  }
  return out;
}

/** Every inbox file the transcript shows, oldest first. */
export function inboxFilesOf(messages: readonly ChatMessage[]): InboxFile[] {
  const out: InboxFile[] = [];
  for (const m of messages) {
    if (m.role !== "assistant") continue;
    for (const p of m.parts) if (p.type === "file") out.push(p.file);
  }
  return out;
}

/** Every page in the transcript, in the order they were published. */
export function surfacesOf(messages: readonly ChatMessage[]): SurfaceItem[] {
  const out: SurfaceItem[] = [];
  for (const m of messages) {
    if (m.role !== "assistant") continue;
    for (const p of m.parts) if (p.type === "surface") out.push(p.surface);
  }
  return out;
}

/** The pages in `next` that are new since `prev` or changed in any field —
 *  what a host's onSurface is told. Pure. */
export function changedSurfaces(
  prev: readonly SurfaceItem[],
  next: readonly SurfaceItem[],
): SurfaceItem[] {
  const before = new Map(prev.map((s) => [s.exposureId, s]));
  return next.filter((s) => {
    const p = before.get(s.exposureId);
    return (
      !p ||
      p.state !== s.state ||
      p.closedReason !== s.closedReason ||
      p.paused !== s.paused ||
      p.title !== s.title ||
      p.expiresAt !== s.expiresAt ||
      p.basePath !== s.basePath ||
      p.workspace !== s.workspace
    );
  });
}

/** Mark the open assistant message done (no-op if none open). */
function closeOpen(messages: ChatMessage[]): ChatMessage[] {
  const open = openAssistant(messages);
  if (!open) return messages;
  const next = messages.slice();
  next[next.length - 1] = { ...open, status: "done" };
  return next;
}

/** Add a delivery as a channel row: onto the last row when the previous
 *  delivery made it (one batch is one row), else as a new row after a
 *  closed reply. A turn the delivery joins mid-way continues below it, so the
 *  reply before it is closed here. A message already shown is not shown
 *  again (delivery is at least once, and a transcript holds each message
 *  twice: its channel_input row first, then its channel_delivery event), but
 *  what the later copy adds (who published it, the whole payload) is kept:
 *  without it a reload would show a person's event as the app's. */
function addDelivery(messages: ChatMessage[], d: ChannelDelivery): ChatMessage[] {
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role !== "channel") continue;
    const j = m.deliveries.findIndex((x) => x.messageId === d.messageId);
    if (j < 0) continue;
    const merged = mergeDelivery(m.deliveries[j], d);
    if (merged === m.deliveries[j]) return messages;
    const deliveries = m.deliveries.slice();
    deliveries[j] = merged;
    const next = messages.slice();
    next[i] = { ...m, deliveries };
    return next;
  }
  const last = messages[messages.length - 1];
  if (last && last.role === "channel") {
    const next = messages.slice();
    next[next.length - 1] = { ...last, deliveries: [...last.deliveries, d] };
    return next;
  }
  return [...closeOpen(messages), { role: "channel", deliveries: [d] }];
}

/** The shown copy with what a later copy of the same message adds. */
function mergeDelivery(shown: ChannelDelivery, again: ChannelDelivery): ChannelDelivery {
  const add: Partial<ChannelDelivery> = {};
  for (const k of ["publisherKind", "publisher", "publisherRole", "actingFor"] as const) {
    if (shown[k] === undefined && again[k] !== undefined) add[k] = again[k];
  }
  if (shown.payload === undefined && again.payload !== undefined) add.payload = again.payload;
  return Object.keys(add).length ? { ...shown, ...add } : shown;
}

function appendDelta(
  m: AssistantMessage,
  kind: "text" | "thinking",
  text: string,
): AssistantMessage {
  if (!text) return m;
  const parts = m.parts.slice();
  const last = parts[parts.length - 1];
  if (last && last.type === kind) {
    parts[parts.length - 1] = { type: kind, text: last.text + text };
  } else {
    parts.push({ type: kind, text });
  }
  return { ...m, parts };
}

function addTool(m: AssistantMessage, call: ToolCall): AssistantMessage {
  return { ...m, parts: [...m.parts, { type: "tool", call }] };
}

function addNotice(
  m: AssistantMessage,
  level: "warn" | "info" | "error",
  text: string,
): AssistantMessage {
  return { ...m, parts: [...m.parts, { type: "notice", level, text }] };
}

/** Attach a tool_result to its call, wherever that call is: stopping a turn
 *  closes the reply on screen before the runtime sends the stopped call's
 *  result. Matched by the call's id, newest reply first because a provider may
 *  reuse ids across turns. A result without an id goes to the first call still
 *  awaiting one (results arrive in call order). Unmatched, it changes nothing. */
function attachToolResult(
  messages: ChatMessage[],
  id: string | undefined,
  result: string,
  isError: boolean | undefined,
): ChatMessage[] {
  for (let mi = messages.length - 1; mi >= 0; mi--) {
    const m = messages[mi];
    if (m.role !== "assistant") continue;
    const pi = m.parts.findIndex(
      (p) => p.type === "tool" && p.call.result === undefined && (!id || p.call.id === id),
    );
    const part = m.parts[pi];
    if (part?.type !== "tool") continue;
    const { stopped: _, ...call } = part.call;
    const parts = m.parts.slice();
    parts[pi] = { type: "tool", call: { ...call, result, isError } };
    const next = messages.slice();
    next[mi] = { ...m, parts };
    return next;
  }
  return messages;
}

/** The turn is over, so a call still without a result is not running. The
 *  runtime sends none for a call it had not started when the turn was stopped.
 *  A result that does come later replaces the mark. */
function stopUnfinishedCalls(messages: ChatMessage[]): ChatMessage[] {
  const unfinished = (p: MessagePart) => p.type === "tool" && p.call.result === undefined && !p.call.stopped;
  return messages.map((m) =>
    m.role === "assistant" && m.parts.some(unfinished)
      ? {
          ...m,
          parts: m.parts.map((p) => (p.type === "tool" && unfinished(p) ? { ...p, call: { ...p.call, stopped: true } } : p)),
        }
      : m,
  );
}

function pushUser(
  messages: ChatMessage[],
  text: string,
  attachments?: SentAttachment[],
): ChatMessage[] {
  return [...closeOpen(messages), { role: "user", text, attachments }];
}

/** Stamp the reasoning duration onto the open assistant's most recent
 *  still-active (durationMs-less) thinking part — marking that the model
 *  finished thinking and started answering. */
function stampThinkingDuration(messages: ChatMessage[], ms: number): ChatMessage[] {
  const open = openAssistant(messages);
  if (!open) return messages;
  const parts = open.parts.slice();
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    if (p.type === "thinking" && p.durationMs === undefined) {
      parts[i] = { ...p, durationMs: ms };
      const next = messages.slice();
      next[next.length - 1] = { ...open, parts };
      return next;
    }
  }
  return messages;
}

// ---- Reducer ----

/** `t` words the notes the chat itself writes into the transcript; React's
 *  useReducer passes only the first two, so it is English unless bound. */
export function chatReducer(state: ChatState, action: ChatAction, t: ChatMessages = en): ChatState {
  switch (action.kind) {
    case "reset":
      return { ...initialChatState, ...action.seed };
    case "clearInterrupt":
      return { ...state, pendingInterrupt: null };
    case "turnStopped":
      // Operator stopped the current turn (RFC BH cancelTurn): the run parks at
      // awaiting_input with the session intact — so we drop any pending
      // question, mark it parked (ready for the next message / compaction), and
      // note it in the transcript.
      return {
        ...state,
        pendingInterrupt: null,
        awaitingInput: true,
        suggestion: null,
        messages: [
          ...stopUnfinishedCalls(closeOpen(state.messages)),
          {
            role: "assistant",
            status: "done",
            parts: [{ type: "notice", level: "info", text: t.notices.stopped }],
          },
        ],
      };
    case "compacted":
      // Compaction summarized the parked run's context. Post the before→after
      // result as a transcript notice, and set contextTokens to the new
      // footprint so the HUD gauge updates now instead of staying stale until
      // the next turn's usage event.
      return {
        ...state,
        messages: [
          ...closeOpen(state.messages),
          {
            role: "assistant",
            status: "done",
            parts: [
              {
                type: "notice",
                level: "info",
                text: `${t.notices.compacted}: ${t.notices.tokensMoved(formatCount(action.before), formatCount(action.after))}`,
              },
            ],
          },
        ],
        metrics: { ...state.metrics, contextTokens: action.after },
      };
    case "user":
      return {
        ...state,
        awaitingInput: false,
        suggestion: null,
        messages: pushUser(state.messages, action.text, action.attachments),
      };
    case "thinkingDuration":
      return {
        ...state,
        messages: stampThinkingDuration(state.messages, action.ms),
      };
    case "event":
      return applyEvent(foldSuggestion(state, action.event), action.event, t);
  }
}

/** Keep, replace or drop the suggested next message for `ev`. Any event but an
 *  admission report makes a shown one stale, as in the SDK's own session. One
 *  that arrives after the user already answered is dropped: a re-attached
 *  stream relays it from a poll, which can lose that race. */
function foldSuggestion(state: ChatState, ev: ChatEvent): ChatState {
  if (ev.type === "queued" || ev.type === "admitted") return state;
  const text = ev.type === "prompt_suggestion" && state.awaitingInput ? ev.prompt_suggestion?.text : undefined;
  if (text) return { ...state, suggestion: { text } };
  return state.suggestion ? { ...state, suggestion: null } : state;
}

function applyEvent(state: ChatState, ev: ChatEvent, t: ChatMessages): ChatState {
  switch (ev.type) {
    case "agent":
    case "session":
      return {
        ...state,
        runId: ev.run_id ?? ev.agent_id ?? state.runId,
        sessionId: ev.session_id ?? state.sessionId,
      };

    case "text":
      return {
        ...state,
        awaitingInput: false,
        messages: updateOpenAssistant(state.messages, (m) =>
          appendDelta(m, "text", ev.text ?? ""),
        ),
      };

    case "thinking":
      return {
        ...state,
        awaitingInput: false,
        messages: updateOpenAssistant(state.messages, (m) =>
          appendDelta(m, "thinking", ev.text ?? ""),
        ),
      };

    case "tool_call":
      if (!ev.tool_use) return state;
      return {
        ...state,
        awaitingInput: false,
        messages: updateOpenAssistant(state.messages, (m) =>
          addTool(m, {
            id: ev.tool_use!.id,
            name: ev.tool_use!.name,
            input: ev.tool_use!.input,
          }),
        ),
      };

    case "tool_result":
      return {
        ...state,
        messages: attachToolResult(state.messages, ev.tool_use?.id, ev.text ?? "", ev.is_error),
      };

    case "usage":
      if (!ev.usage) return state;
      return {
        ...state,
        metrics: accumulateUsage(state.metrics, ev.usage),
        servingModel: ev.usage.model ?? state.servingModel,
        // The SDK's Usage type omits `provider`, but the wire includes the
        // provider that actually served the call.
        servingProvider:
          (ev.usage as { provider?: string }).provider ?? state.servingProvider,
      };

    case "provider_fallback":
      // Surface the switch inline so an override that failed over is visible.
      return ev.fallback
        ? {
            ...state,
            servingModel: ev.fallback.new_model ?? state.servingModel,
            servingProvider: ev.fallback.new_provider ?? state.servingProvider,
            messages: updateOpenAssistant(state.messages, (m) =>
              addNotice(m, "warn", describeFallback(ev.fallback!, t)),
            ),
          }
        : state;

    case "limit":
      // Token-budget crossing (RFC AW). Surface inline where it happened: a
      // soft crossing warns (run continues); a hard crossing is an error (the
      // budget is reached, further runs are blocked at admission).
      if (!ev.limit) return state;
      return {
        ...state,
        messages: updateOpenAssistant(state.messages, (m) =>
          addNotice(m, ev.limit!.severity === "hard" ? "error" : "warn", describeLimit(ev.limit!, t)),
        ),
      };

    case "capability_inert":
      // A tool the agent holds and this run cannot use. Emitted once at run
      // start, and again mid-run when loomcycle re-reads the caller's access
      // rules (LOOMCYCLE_ACL_LIVE) and they take a tool away. Without a line
      // here, "the agent did not use the tool" and "the agent was not allowed
      // to" read the same.
      if (!ev.capability_inert) return state;
      return {
        ...state,
        messages: postNotice(state.messages, "warn", describeInert(ev.capability_inert, t)),
      };

    case "context_compaction":
    case "context_recap": {
      // The runtime distilled the working context. Until now these fell through
      // `default:` and the user saw nothing at all — no note, no metric move —
      // so "it never compacted" and "it compacted and barely helped" looked
      // identical from the chat, which is how a conversation reached the top of
      // its window with nobody able to say whether anything had tried.
      const d = ev.type === "context_recap" ? ev.context_recap : ev.context_compaction;
      if (!d) return state;
      const kind = ev.type === "context_recap" ? "recap" : "compaction";
      return {
        ...state,
        // The gauge would otherwise stay stale until the next turn's usage
        // event, showing a full window that is no longer full.
        metrics:
          typeof d.after_tokens === "number"
            ? { ...state.metrics, contextTokens: d.after_tokens }
            : state.metrics,
        messages: postNotice(state.messages, "info", describeDistill(kind, d, t)),
      };
    }

    case "context_distill_declined": {
      // The runtime crossed its threshold and then did nothing. Without this
      // the transcript could not distinguish "it never tried" from "it tried
      // and could not" — which is how a conversation reached the top of its
      // window with the reason sitting unreported on the server the whole time.
      //
      // The LEVEL comes from the runtime's own severity (1.85.0), the same way
      // the `limit` event's does. A `reasoning_keep` decline is the operator's
      // setting working exactly as asked — reporting that as a warning cries
      // wolf, and a reader who learns to ignore these misses the one that
      // matters. `split_declined` at 90% is a real warning. A pre-1.85 runtime
      // sends no severity, and warn stays the safe default there.
      //
      // "The run is about to fail" is no longer this event's job: 1.85.0 has
      // context_exhausted for exactly that, handled below.
      if (!ev.context_distill) return state;
      return {
        ...state,
        messages: postNotice(
          state.messages,
          ev.context_distill.severity === "info" ? "info" : "warn",
          describeDistillDeclined(ev.context_distill, t),
        ),
      };
    }

    case "context_exhausted": {
      // 1.85.0. The window is at or above the threshold where distillation was
      // supposed to reclaim it, and nothing did. The runtime draws a hard line
      // between this and a decline — "a decline says this path did nothing and
      // here is why, routine and sometimes correct; exhaustion says the run is
      // heading for the provider's limit" — so rendering them at the same
      // level would throw away the distinction it exists to make.
      //
      // Error, matching how `limit` treats its hard severity: it is the one
      // notice in the transcript a reader must act on. The run has not
      // necessarily failed yet, and the text says so rather than claiming it.
      if (!ev.context_exhausted) return state;
      return {
        ...state,
        messages: postNotice(
          state.messages,
          "error",
          describeContextExhausted(ev.context_exhausted, t),
        ),
      };
    }

    case "override": {
      // RFC DC: an operator retuned this run mid-flight. Post it where it
      // happened — a settings change is exactly the context someone needs when
      // the answers change character partway down a transcript.
      //
      // A ROUTING retune produces TWO frames — the operator's request, then the
      // routing the run adopted — so shouldPostOverride decides which of them
      // earns a line. See its comment for why a routing-only request is left to
      // its outcome while a budget change is not.
      if (!ev.override || !shouldPostOverride(ev.override)) return state;
      return {
        ...state,
        messages: postNotice(state.messages, "info", describeOverride(ev.override, t)),
      };
    }

    case "surface":
      if (!ev.surface?.exposure_id) return state;
      return { ...state, messages: openSurface(state.messages, ev.surface) };

    case "file_captured": {
      // The same capture can come twice (a live stream, then a re-attach's
      // replay); a later run's file of the same name is a new file.
      const file = inboxFileFrom(ev.file);
      if (!file) return state;
      const seen = inboxFilesOf(state.messages).some((f) => f.path === file.path && f.runId === file.runId);
      if (seen) return state;
      return { ...state, messages: postPart(state.messages, { type: "file", file }) };
    }

    case "surface_closed":
      if (!ev.surface?.exposure_id) return state;
      return { ...state, messages: closeSurface(state.messages, ev.surface) };

    case "surface_parked":
      // A persistent surface outlived its run (RFC IH §6.13.2): kept, not
      // closed. A closed page stays closed.
      if (!ev.surface?.exposure_id) return state;
      return {
        ...state,
        messages:
          mapSurface(state.messages, ev.surface.exposure_id, (s) => (s.state === "live" ? { ...s, parked: true } : s)) ??
          state.messages,
      };

    case "workspace_lost":
    case "workspace_ready": {
      // loomcycle 1.180: a workspace the run owns lost its worker, or got it
      // back. Said for every workspace, with or without a page; the run's
      // model is told the same in its next call.
      const ws = ev.workspace_state;
      if (!ws?.workspace) return state;
      const lost = ev.type === "workspace_lost";
      return {
        ...state,
        messages: postNotice(
          setPagesPaused(state.messages, ws, lost),
          lost ? "warn" : "info",
          lost ? t.surface.workspaceLost(ws.workspace) : t.surface.workspaceReady(ws.workspace),
        ),
      };
    }

    case "interruption_pending":
      return { ...state, pendingInterrupt: ev.interruption ?? null };

    case "channel_delivery": {
      const d = deliveryFrom(ev);
      if (!d) return state;
      return { ...state, awaitingInput: false, messages: addDelivery(state.messages, d) };
    }

    case "turn_cancelled":
      return { ...state, messages: stopUnfinishedCalls(state.messages) };

    case "awaiting_input":
      return { ...state, awaitingInput: true, messages: stopUnfinishedCalls(closeOpen(state.messages)) };

    case "user_input":
      return {
        ...state,
        messages: pushUser(state.messages, ev.user_input?.text ?? ev.text ?? ""),
      };

    case "steer":
      // Never render steer frames. A LIVE steer echoes the optimistic user add
      // (→ duplicate), and loomcycle's interactive/re-attach replay synthesizes
      // steer(source="replay") frames from stored user_input rows — which
      // FLATTEN the role:system system prompt into the text, with no role to
      // filter on. User turns come from the optimistic add (live) or from
      // role-filtered user_input events (reload via getTranscript).
      return state;

    case "done":
      return { ...state, messages: stopUnfinishedCalls(finalize(state.messages, "done", ev.stop_reason, ev.reasoning)) };

    case "error":
      return { ...state, messages: stopUnfinishedCalls(finalizeError(state.messages, ev.error ?? "error")) };

    // started, retry, host_widened, channel_*, spawn_*, _meta — not rendered
    // as messages.
    default:
      return state;
  }
}

function finalize(
  messages: ChatMessage[],
  status: "done" | "error",
  stopReason: string | undefined,
  reasoning: string | undefined,
): ChatMessage[] {
  const open = openAssistant(messages);
  if (!open) return messages;
  let m: AssistantMessage = open;
  // Some providers only deliver the reasoning trace at done — surface it as a
  // thinking part if we didn't stream one.
  if (reasoning && !m.parts.some((p) => p.type === "thinking")) {
    m = { ...m, parts: [{ type: "thinking", text: reasoning }, ...m.parts] };
  }
  m = { ...m, status, stopReason };
  const next = messages.slice();
  next[next.length - 1] = m;
  return next;
}

function finalizeError(messages: ChatMessage[], error: string): ChatMessage[] {
  const open = openAssistant(messages);
  if (open) {
    const next = messages.slice();
    next[next.length - 1] = { ...open, status: "error", error };
    return next;
  }
  return [...messages, { role: "assistant", parts: [], status: "error", error }];
}

/** Fold a fetched transcript straight into the message view model, reusing the
 *  exact live-stream path (transcriptToEvents → the reducer). For read-only
 *  consumers (e.g. a compact tile preview) that want messages without running a
 *  full <Chat>. Pure. */
export function foldTranscript(transcript: TranscriptResponse, t: ChatMessages = en): ChatMessage[] {
  let state = initialChatState;
  for (const event of transcriptToEvents(transcript)) {
    state = chatReducer(state, { kind: "event", event }, t);
  }
  return state.messages;
}
