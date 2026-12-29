import WorkspaceStatusStrip from "./components/WorkspaceStatusStrip";
import { useWorkspaceStatus } from "./hooks/useWorkspaceStatus";
import { usesWorkspace } from "./lib/workspaceStatus";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Settings2 } from "lucide-react";
import { createLoomcycleClient, type Connection } from "./lib/createClient";
import { configIsCustom, type ChatConversation, type ConversationOverrides } from "./types";
import { changedSurfaces, inboxFilesOf, surfacesOf, type SurfaceItem, type UserMessage } from "./lib/eventReducer";
import { useAgents } from "./hooks/useAgents";
import { useChat } from "./hooks/useChat";
import { useEffectiveConfig } from "./hooks/useEffectiveConfig";
import { effectiveFields, inertSettings } from "./lib/effective";
import { estimateConversationTokens } from "./lib/metrics";
import { createDocPreviewCache } from "./lib/docPreview";
import { DocLinksContext, type DocLinks, type DocumentOpenTarget } from "./hooks/useDocLinks";
import { ReadAloudContext, useReadAloud } from "./hooks/useReadAloud";
import { SurfacePinsContext, type SurfacePins } from "./hooks/useSurfacePins";
import { SurfaceHostContext, type SurfaceHost } from "./hooks/useSurfaceFrame";
import { InboxHostContext, type InboxHost } from "./hooks/useInboxDownload";
import { useSpeechCaps } from "./hooks/useSpeechCaps";
import { useVoiceInput } from "./hooks/useVoiceInput";
import { useVoiceReplies } from "./hooks/useVoiceReplies";
import type { StagedAttachment } from "./lib/attachments";
import AgentPicker from "./components/AgentPicker";
import OverridesPanel from "./components/OverridesPanel";
import MessageList from "./components/MessageList";
import Composer, { type ComposerHandle } from "./components/Composer";
import MetricsHud from "./components/MetricsHud";
import CompactButton from "./components/CompactButton";
import InterruptCard from "./components/InterruptCard";
import ChatHeader from "./components/ChatHeader";
import { resolveHeader, type ChatHeaderOptions } from "./lib/header";
import { pinConversation, unpinConfig } from "./lib/pinned";
import { I18nContext, resolveMessages, type ChatI18n, type ChatMessagesOverride } from "./i18n";

export interface ChatProps {
  /** How to reach loomcycle. The component builds (and memoizes) its client. */
  connection: Connection;
  /** The conversation to drive — controlled by the host, which owns selection
   *  and persistence. */
  conversation: ChatConversation;
  /** Write-back for state the chat produces: session/run/fork ids, title, and
   *  the agent/config the user picks in the header. */
  onConversationChange: (patch: Partial<ChatConversation>) => void;
  /** Force the palette. Omit to inherit a light/dark ancestor (a host that sets
   *  data-theme on a wrapper or <html>); the component defaults to dark. */
  theme?: "light" | "dark";
  /** Inline style spread onto the root `.loomchat` element. The intended use is
   *  overriding the CSS tokens the whole surface reads from — e.g.
   *  `style={{ "--accent": agentColor } as CSSProperties}` — so a host (like an
   *  agent tile / overlay) can recolor the chat per agent. */
  style?: CSSProperties;
  /** Called when the run's active state changes. `running` = the agent is
   *  working (thinking / responding / using tools); `needsInput` = it parked on
   *  a question. Lets a host show a live activity indicator — the aggregate
   *  run-state feed lags a just-started run and can't tell working from parked. */
  onRunStatus?: (status: { running: boolean; needsInput: boolean }) => void;
  /** The conversation's stored recap summary, shown as a ghost note at the top
   *  of the transcript. The host supplies it (e.g. from the History tool). */
  recap?: string;
  /** Agent-name suggestions for the free-text fallback the picker shows when the
   *  agent library can't be read (a user token 403s on the tenant-scoped list). */
  knownAgents?: string[];
  /** Which agents the picker offers, by name — e.g. only a host's chat
   *  agents. The conversation's current agent is always offered, and a filter
   *  that matches no agent is ignored, so the picker is never left empty.
   *  Omit to offer every agent. */
  agentFilter?: (name: string) => boolean;
  /** Whether pressing Escape cancels this chat's current turn (RFC BH). Default
   *  true. The Escape listener is window-global, so a host stacking several
   *  <Chat> panes must set this true for ONLY the focused pane — otherwise one
   *  Escape cancels every running pane at once. */
  escapeStops?: boolean;
  /** Seed the composer with this text on first mount (the user reviews and sends
   *  it). Lets a host open a chat pre-filled with a task — e.g. the workflow
   *  board starting an orchestrator with the board's context. */
  initialInput?: string;
  /** A message the host sends as the user, at once: as if typed and sent with
   *  Enter, so it steers a live run or resumes an ended one, but the user's own
   *  draft stays as it is. Each `id` is sent once; a new message is a new object
   *  with a new `id`. It waits while the composer could not send (no agent, an
   *  open question), while the conversation is loading, and while its first run
   *  is starting. It goes to the conversation on screen when it can be sent.
   *  Clear it on `onSubmitted`: a <Chat> mounted again with the same object does
   *  not resend it, but one given a copy of it does. */
  submit?: { id: string | number; text: string };
  /** Told once per `submit.id`: `ok` when the runtime took the message. False
   *  when it did not (blank text, or an error the transcript shows) or when the
   *  send was cut off before the runtime confirmed it. */
  onSubmitted?: (id: string | number, ok: boolean) => void;
  /** Show a document the agent linked (`[title](loom:doc/<id>)` or
   *  `loom:chunk/<id>`, and the ids in its Document tool results). A chunk link
   *  arrives with its document already looked up. Omit it and the links still
   *  preview on hover, with no control to open them. */
  onOpenDocument?: (target: DocumentOpenTarget) => void;
  /** Voice controls (RFC FX). Each shows only where the connected loomcycle
   *  (1.140+) offers it to this user, as its `whoami` reports. `false` turns
   *  voice off for this host; `{ output: false }` hides read-aloud and
   *  `{ input: false }` the microphone. `language` is the host's preferred
   *  language for voice input, until the user picks one in the chat.
   *  `ensureMicrophone` is asked before each take opens the microphone, for a
   *  host that gets permission another way (a Chrome extension's side panel
   *  cannot show the prompt): resolve false and the take ends quietly. */
  voice?:
    | false
    | { output?: boolean; input?: boolean; language?: string; ensureMicrophone?: () => Promise<boolean> };
  /** Told of each workspace page the agent publishes (RFC GW §5.3): once when
   *  it appears, and again whenever it changes (closed, a new deadline). A
   *  transcript loaded on open reports its pages again, so a host keeping an
   *  index dedupes by `exposureId`. */
  onSurface?: (surface: SurfaceItem) => void;
  /** Exposure ids of the pages the host has pinned. With `onPinSurface`, a
   *  page card shows Pin / Unpin. */
  pinnedSurfaces?: readonly string[];
  /** Pin (`pin` true) or unpin a page, for a host that keeps an app panel. */
  onPinSurface?: (surface: SurfaceItem, pin: boolean) => void;
  /** The top bar. `false` renders none — for a host that has chosen the
   *  agent itself. An object turns single controls off (each defaults to
   *  shown) and can let the user collapse the bar to a strip. A control the
   *  host turns off cannot be turned back on by the user. */
  header?: ChatHeaderOptions | false;
  /** Run this agent, whatever the conversation record names. The picker is not
   *  shown, and the agent is never written into the record. */
  agent?: string;
  /** Override keys (model, tier, effort, …) fixed by the host. Each key with a
   *  value wins over the user's settings for that key and is never written into
   *  the record; keys the host leaves out stay the user's. Hide the Config
   *  control (`header.config: false`) to keep the user out of the settings. */
  overrides?: ConversationOverrides;
  /** The chat's language, as a BCP 47 tag ("ru", "uk-UA"). The chat ships
   *  English, Russian and Ukrainian; any other language shows English unless
   *  `messages` supplies it. Also the voice input language, when `voice` names
   *  none. Default English. */
  locale?: string;
  /** Strings over the language's own, section by section — to reword one, or
   *  to supply a language the chat does not ship. Pass a stable object (a
   *  module constant or a memo): a new one rebuilds the chat's text. */
  messages?: ChatMessagesOverride;
  /** Show the latest status a long job in the agent's workspace reported on a
   *  status channel (RFC HL), above the composer. Read by polling while the
   *  chat is on screen, only once the conversation has used a workspace.
   *  Default true. */
  workspaceStatus?: boolean;
  /** Show the next message the runtime expects from the user as grey text in
   *  the empty input: Tab or → takes it, Enter then sends it (RFC IS). Only
   *  for agents that turn `suggestions` on. `false` hides them and, with
   *  each message to a live run, asks loomcycle not to make the next one,
   *  since each is a paid model call. A new run still makes one, after its
   *  first reply. Default true. */
  suggestions?: boolean;
  /** Let what is behind the chat show through the surfaces it paints itself:
   *  message bubbles, tool cards, code blocks and the input. The chat has no
   *  background of its own behind them, so the host makes its panel see-through
   *  too. Menus and pop-ups stay solid. Default false. */
  translucent?: boolean;
}

// The `submit` objects already sent by any <Chat> on the page, so one that is
// remounted with the same object does not send it again.
const sentSubmits = new WeakSet<object>();

// The embeddable chat surface for a single conversation: agent picker, model /
// thinking config, streamed messages (text, reasoning, tools), token metrics,
// context compaction, interrupts, and an attachment-aware composer. The host
// supplies the connection and the conversation record and persists the patches
// this emits; everything else (which chat is shown, the list) lives outside.
export default function Chat({
  connection,
  conversation,
  onConversationChange,
  theme,
  style,
  onRunStatus,
  recap,
  knownAgents,
  agentFilter,
  escapeStops = true,
  initialInput,
  submit,
  onSubmitted,
  onOpenDocument,
  voice,
  onSurface,
  pinnedSurfaces,
  onPinSurface,
  header,
  agent,
  overrides,
  locale,
  workspaceStatus = true,
  suggestions = true,
  translucent = false,
  messages,
}: ChatProps) {
  const i18n = useMemo<ChatI18n>(
    () => ({ locale: locale ?? "en", t: resolveMessages(locale, messages) }),
    [locale, messages],
  );
  const { t } = i18n;
  const client = useMemo(
    () => createLoomcycleClient(connection),
    // A new client only when the connection identity changes; the host should
    // pass a stable `fetch`.
    [connection.baseUrl, connection.token, connection.fetch],
  );
  const { agents, loading, error } = useAgents(client);
  // One preview cache per client, shared by every link in the conversation.
  const previews = useMemo(() => createDocPreviewCache((input) => client.document(input), t), [client, t]);
  const docLinks = useMemo<DocLinks>(() => ({ previews, open: onOpenDocument }), [previews, onOpenDocument]);
  const [showConfig, setShowConfig] = useState(false);
  // A pinned agent leaves the picker nothing to choose.
  const bar = resolveHeader(agent && header !== false ? { ...header, agent: false } : header);
  const [barCollapsed, setBarCollapsed] = useState(() => bar?.defaultCollapsed ?? false);
  const speechCaps = useSpeechCaps(client, {
    output: voice !== false && voice?.output !== false,
    input: voice !== false && voice?.input !== false,
  });
  const readAloud = useReadAloud(client, speechCaps.speech, conversation.id, t);
  const composerRef = useRef<ComposerHandle>(null);
  const pickVoiceLanguage = useCallback(
    (language: string) => onConversationChange({ voiceLanguage: language }),
    [onConversationChange],
  );
  const voiceInput = useVoiceInput(client, speechCaps.transcription, speechCaps.speech, {
    picked: conversation.voiceLanguage,
    onPick: pickVoiceLanguage,
    host: (voice && voice.language) || locale,
    t,
    onText: (text, fromHold) => composerRef.current?.insert(text, { send: fromHold }),
    resetKey: conversation.id,
    // Stop a reading (the mic would record it) and unlock audio inside the
    // gesture, so the reply to this message can be read on its own later.
    onGesture: () => readAloud?.prime(),
    ensureMicrophone: voice ? voice.ensureMicrophone : undefined,
  });

  // What the chat runs: the record with the host's pins over it.
  const pinned = useMemo(
    () => pinConversation(conversation, { agent, overrides }),
    [conversation, agent, overrides],
  );
  const baseDef = agents.find(
    (a) => a.name === pinned.baseAgent,
  )?.static_definition;
  const chat = useChat(client, pinned, onConversationChange, t, suggestions);
  const surfaces = useMemo(() => surfacesOf(chat.state.messages), [chat.state.messages]);
  const hasWorkspace = useMemo(() => usesWorkspace(chat.state.messages), [chat.state.messages]);
  const jobStatuses = useWorkspaceStatus(client, chat.state.runId, workspaceStatus && hasWorkspace);
  const reportedSurfaces = useRef<SurfaceItem[]>([]);
  useEffect(() => {
    const changed = changedSurfaces(reportedSurfaces.current, surfaces);
    reportedSurfaces.current = surfaces;
    if (onSurface) for (const s of changed) onSurface(s);
  }, [surfaces, onSurface]);
  const surfacePins = useMemo<SurfacePins | null>(
    () => (onPinSurface ? { pinned: new Set(pinnedSurfaces ?? []), toggle: onPinSurface } : null),
    [pinnedSurfaces, onPinSurface],
  );
  // A frame that finds its page closed tells the host too: an idle close is
  // written only to the transcript, so the stream may never say so.
  const onSurfaceRef = useRef(onSurface);
  onSurfaceRef.current = onSurface;
  const surfaceHost = useMemo<SurfaceHost>(
    () => ({
      client,
      frameBase: connection.frameBaseUrl ?? connection.baseUrl,
      onClosed: (s) => onSurfaceRef.current?.(s),
    }),
    [client, connection.frameBaseUrl, connection.baseUrl],
  );
  const inboxFiles = useMemo(() => inboxFilesOf(chat.state.messages), [chat.state.messages]);
  const inboxHost = useMemo<InboxHost>(
    () => ({ client, files: inboxFiles, ...(chat.state.runId && { runId: chat.state.runId }) }),
    [client, inboxFiles, chat.state.runId],
  );
  const voiceReplies = useVoiceReplies(readAloud, chat.running, chat.state.messages, conversation.id);
  // Voice conversation mode (RFC FX §7.3) needs both directions.
  const canVoiceReply = !!voiceInput && !!readAloud && !readAloud.state.unavailable;
  const send = (text: string, attachments: StagedAttachment[], origin: { voice: boolean }) => {
    voiceReplies.sent(origin.voice && canVoiceReply && !!conversation.voiceReplies, chat.state.messages.length);
    return chat.send(text, attachments);
  };
  const stop = () => {
    voiceReplies.cancel();
    void chat.cancel();
  };
  // What the live run actually uses, for the settings panel. Re-read whenever a
  // turn ends or the run changes: the report is a snapshot, and a turn is when
  // a retune or a fallback can have moved something.
  const effectiveReport = useEffectiveConfig(
    client,
    chat.state.runId,
    chat.state.messages.length,
  );
  const effective = useMemo(() => effectiveFields(effectiveReport), [effectiveReport]);
  const inert = useMemo(() => inertSettings(effectiveReport), [effectiveReport]);

  // Esc stops the current operation, like Claude Code — a live turn or a run
  // parked on a question — via RFC BH turn-cancel: the chat stays alive to
  // continue, it isn't terminated. Window-level so it works regardless of focus;
  // gated so it never fires (and never preventDefaults) on an idle chat.
  const { running, cancel } = chat;
  const parked = chat.state.pendingInterrupt;
  useEffect(() => {
    // Skip when idle (never preventDefault an inert Escape) or when the host has
    // handed Escape to another pane (escapeStops=false) — see the prop doc.
    if ((!running && !parked) || !escapeStops) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        voiceReplies.cancel(); // a stopped turn's reply is not read
        void cancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running, parked, cancel, escapeStops, voiceReplies]);

  // Publish the run's active state to the host (sidebar tile activity dot). A
  // run parked on a question isn't "working" (the loop stays running until the
  // answer, so `running` alone would pulse forever) — report needsInput instead.
  useEffect(() => {
    onRunStatus?.({ running: running && !parked, needsInput: Boolean(parked) });
  }, [running, parked, onRunStatus]);
  // Reset when this chat unmounts (deselected), so its tile stops reading active.
  useEffect(
    () => () => onRunStatus?.({ running: false, needsInput: false }),
    [onRunStatus],
  );

  const custom = configIsCustom(pinned.config);
  const noAgent = !pinned.baseAgent;
  const composerDisabled = noAgent || !!chat.state.pendingInterrupt;

  // The host's message goes out through the composer's own send. A first run
  // that is still starting has no id to steer by, and a second send would start
  // another run beside it, so that is waited out too.
  const canSubmit = chat.loaded && !composerDisabled && !(chat.running && !chat.state.runId);
  const submittedIds = useRef(new Set<string | number>());
  const onSubmittedRef = useRef(onSubmitted);
  onSubmittedRef.current = onSubmitted;
  useEffect(() => {
    if (!submit || !canSubmit || submittedIds.current.has(submit.id) || sentSubmits.has(submit)) return;
    submittedIds.current.add(submit.id);
    sentSubmits.add(submit);
    void send(submit.text, [], { voice: false }).then((ok) => onSubmittedRef.current?.(submit.id, ok));
    // `send` is new on every render; this render's is the one to use.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submit, canSubmit]);

  const m = chat.state.metrics;
  // What the whole conversation weighs, beside what the last prompt carried.
  const conversationTokens = useMemo(
    () => estimateConversationTokens(chat.state.messages),
    [chat.state.messages],
  );
  const hasUsage = m.inputTokens > 0 || m.outputTokens > 0;
  // Tokens left in the model's window, for the attachment budget (null = the
  // model didn't report a window, so we can't enforce).
  const freeTokens =
    m.maxContextTokens > 0 ? Math.max(0, m.maxContextTokens - m.contextTokens) : null;
  // This conversation's prior user messages (oldest first) for ↑/↓ recall.
  const userInputs = chat.state.messages
    .filter((msg): msg is UserMessage => msg.role === "user" && msg.text.trim().length > 0)
    .map((msg) => msg.text);

  return (
    <I18nContext.Provider value={i18n}>
    <section className="loomchat" data-theme={theme} data-translucent={translucent ? "" : undefined} style={style} lang={locale}>
      {bar && (
        <ChatHeader
          options={bar}
          collapsed={barCollapsed}
          onCollapsedChange={setBarCollapsed}
          start={
            <>
              {bar.agent && (
                <AgentPicker
                  value={conversation.baseAgent}
                  onChange={(name) => onConversationChange({ baseAgent: name })}
                  agents={agents}
                  loading={loading}
                  error={error}
                  knownAgents={knownAgents}
                  agentFilter={agentFilter}
                />
              )}
              {bar.config && (
                <button
                  className={custom ? "config-toggle active" : "config-toggle"}
                  onClick={() => setShowConfig((s) => !s)}
                  title={t.overrides.configTitle}
                >
                  <Settings2 size={16} /> {custom ? t.overrides.customButton : t.overrides.configButton}
                </button>
              )}
            </>
          }
          end={
            <>
              {(bar.model || bar.metrics) && (hasUsage || chat.running) && (
                <MetricsHud
                  metrics={chat.state.metrics}
                  conversationTokens={conversationTokens}
                  tokensPerSec={chat.tokensPerSec}
                  running={chat.running}
                  servingModel={chat.state.servingModel}
                  servingProvider={chat.state.servingProvider}
                  showModel={bar.model}
                  showMetrics={bar.metrics}
                />
              )}
              {bar.compact && chat.state.runId && (
                <CompactButton
                  enabled={chat.state.awaitingInput && !chat.running}
                  onCompact={chat.compact}
                />
              )}
            </>
          }
        />
      )}

      {showConfig && bar?.config && !barCollapsed && (
        <OverridesPanel
          config={pinned.config}
          baseDef={baseDef}
          effective={effective}
          inert={inert}
          legacyFork={conversation.forkDefName}
          onChange={(next) => onConversationChange({ config: unpinConfig(next, conversation.config, overrides) })}
        />
      )}

      <DocLinksContext.Provider value={docLinks}>
        <ReadAloudContext.Provider value={readAloud}>
          <SurfacePinsContext.Provider value={surfacePins}>
            <SurfaceHostContext.Provider value={surfaceHost}>
              <InboxHostContext.Provider value={inboxHost}>
                <MessageList
                  messages={chat.state.messages}
                  running={chat.running}
                  recap={recap}
                  compacting={chat.compacting}
                  agent={pinned.baseAgent || undefined}
                />
              </InboxHostContext.Provider>
            </SurfaceHostContext.Provider>
          </SurfacePinsContext.Provider>
        </ReadAloudContext.Provider>
      </DocLinksContext.Provider>

      {chat.state.pendingInterrupt && (
        <InterruptCard
          interrupt={chat.state.pendingInterrupt}
          onResolve={chat.resolveInterrupt}
          onCancel={stop}
        />
      )}

      <WorkspaceStatusStrip statuses={jobStatuses} />

      <Composer
        ref={composerRef}
        voice={voiceInput}
        disabled={composerDisabled}
        running={chat.running}
        freeTokens={freeTokens}
        history={userInputs}
        historyKey={conversation.id}
        initialText={initialInput}
        suggestion={suggestions && !chat.running && !chat.state.pendingInterrupt ? chat.state.suggestion : null}
        onSend={(...args) => void send(...args)}
        onStop={stop}
        voiceReplies={
          canVoiceReply
            ? { on: !!conversation.voiceReplies, onToggle: () => onConversationChange({ voiceReplies: !conversation.voiceReplies }) }
            : null
        }
        placeholder={
          chat.state.pendingInterrupt
            ? t.composer.answerAbove
            : noAgent
              ? bar?.agent
                ? t.composer.pickAgent
                : t.composer.noAgent
              : t.composer.messageAgent(pinned.baseAgent)
        }
      />
    </section>
    </I18nContext.Provider>
  );
}
