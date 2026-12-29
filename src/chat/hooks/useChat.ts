import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type {
  AgentEvent,
  CompactRunResult,
  LoomcycleClient,
} from "@loomcycle/client";
import { type ChatConversation as Conversation } from "../types";
import { startsTurn } from "../lib/channelDelivery";
import {
  chatReducer,
  initialChatState,
  type ChatAction,
  type ChatState,
} from "../lib/eventReducer";
import { lastSeqForRun, transcriptToEvents, type ChatEvent } from "../lib/events";
import { continueOrJoin } from "../lib/joinBusySession";
import { inboxPutApiOf, keepOriginals } from "../lib/inboxUpload";
import { tokensPerSecond } from "../lib/metrics";
import { buildUserSegments, runInputOf } from "../lib/segments";
import type { SentAttachment, StagedAttachment } from "../lib/attachments";
import { retunePayload, toRunOverrides, toStartOnlyOptions } from "../lib/overrides";
import type { ConversationOverrides } from "../types";
import { describeError, isAbortError } from "../lib/errors";
import { en, type ChatMessages } from "../i18n/en";

export interface UseChat {
  state: ChatState;
  running: boolean;
  tokensPerSec: number;
  /** True once the conversation on screen has loaded: its transcript is read
   *  (or failed to) and its run re-attached. A send before that would take over
   *  the load and leave the history unread. */
  loaded: boolean;
  /** Resolves true once the runtime took the message, false when it did not or
   *  nothing confirmed it; the error itself is in the transcript. */
  send: (text: string, attachments?: StagedAttachment[]) => Promise<boolean>;
  cancel: () => void;
  compact: () => Promise<CompactRunResult | undefined>;
  /** True while a compaction request is in flight (drives the in-chat progress). */
  compacting: boolean;
  resolveInterrupt: (answer: string) => Promise<void>;
}

function titleFrom(text: string): string {
  const t = text.trim().replace(/\s+/g, " ");
  return t.length > 48 ? t.slice(0, 47) + "…" : t;
}

// Drives one conversation's interactive run (RFC AI). A conversation is a single
// long-lived interactive run: the first message starts it (parking at end_turn),
// plain follow-ups steer it via sendRunInput, and reopening re-attaches by
// run_id (or replays the transcript). Turns carrying attachments can't use the
// text-only steer path, so they (re)start the run with rich segments via
// continueSession/runStreaming. A monotonic `gen` token marks the active stream
// so a superseding turn never races the one it replaced.
export function useChat(
  client: LoomcycleClient,
  conversation: Conversation | null,
  onChange: (patch: Partial<Conversation>) => void,
  t: ChatMessages = en,
  /** False: ask the runtime, with every message to a live run, for no
   *  suggested next message (RFC IS): a paid model call nobody would see.
   *  Not said when a run starts: there it is a per-run setting, and a token or
   *  agent locked to its own settings refuses the whole run over one. */
  suggestions = true,
): UseChat {
  // Read where a message is written, so a language change needs no new callbacks.
  const messages = useRef(t);
  messages.current = t;
  const reducer = useCallback((s: ChatState, a: ChatAction) => chatReducer(s, a, messages.current), []);
  const [state, dispatch] = useReducer(reducer, initialChatState);
  const [running, setRunning] = useState(false);
  // Read inside consume, which outlives renders. runningRef mirrors `running`;
  // stoppingRef is set by Esc until the run parks, so the deltas still in
  // flight from the stopped turn do not look like a new one.
  const runningRef = useRef(false);
  runningRef.current = running;
  const stoppingRef = useRef(false);
  const [tokensPerSec, setTps] = useState(0);

  // The id of the conversation that has loaded, and the load in progress: a
  // superseded load (a switch, StrictMode's second mount) must not report.
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const loadRef = useRef(0);

  const abortRef = useRef<AbortController | null>(null);
  const genRef = useRef(0); // active-stream generation
  const runIdRef = useRef("");
  const liveRef = useRef(false);
  // The overlay the CURRENT run was last started or continued with, so a later
  // edit can be recognised as movement. Null means "unknown": on re-attach we
  // did not send this run's overrides and no endpoint reads them back, so the
  // honest move is to re-assert rather than assume they match.
  const appliedConfigRef = useRef<ConversationOverrides | null>(null);

  const turnStartRef = useRef(0);
  const outputTokensRef = useRef(0);
  const outputAtTurnStartRef = useRef(0);
  const turnCharsRef = useRef(0);
  const lastTpsTsRef = useRef(0);
  // Reasoning-phase timing: start on the first `thinking` delta, stop when the
  // model starts answering (or the turn ends) → "Thought for N s".
  const thinkingActiveRef = useRef(false);
  const thinkingStartRef = useRef(0);

  const beginTurnTiming = useCallback(() => {
    turnStartRef.current = Date.now();
    outputAtTurnStartRef.current = outputTokensRef.current;
    turnCharsRef.current = 0;
    lastTpsTsRef.current = 0;
    thinkingActiveRef.current = false;
    setTps(0);
  }, []);

  // Consume an event stream into the reducer, tagged with its generation. A
  // newer stream (gen bump) makes this one stop dispatching and stop owning the
  // running/live flags. `rethrowStartError` lets the re-attach path detect a
  // dead run (error before any frame) and fall back to the transcript.
  // `onTaken` hears whether the runtime took the turn this stream carries: its
  // first frame says so. Only the first call counts (it resolves a promise).
  const consume = useCallback(
    async (stream: AsyncIterable<AgentEvent>, gen: number, onTaken?: (ok: boolean) => void) => {
      liveRef.current = true;
      try {
        for await (const ev of stream) {
          onTaken?.(ev.type !== "error");
          if (genRef.current !== gen) break;
          const event = ev as ChatEvent;
          if (event.type === "agent") {
            if (event.run_id) runIdRef.current = event.run_id;
          }

          // Time the reasoning phase and stamp its duration onto the thinking
          // part the moment the model stops thinking (first answer/tool/done).
          if (event.type === "thinking") {
            if (!thinkingActiveRef.current) {
              thinkingActiveRef.current = true;
              thinkingStartRef.current = Date.now();
            }
          } else if (
            thinkingActiveRef.current &&
            (event.type === "text" ||
              event.type === "tool_call" ||
              event.type === "done" ||
              event.type === "error" ||
              event.type === "awaiting_input")
          ) {
            thinkingActiveRef.current = false;
            dispatch({ kind: "thinkingDuration", ms: Date.now() - thinkingStartRef.current });
          }

          // A turn this tab did not send: a waking channel message (RFC HL), or
          // the conversation driven from elsewhere. Show it as running so Stop
          // and Esc reach it and the indicator is true.
          if (!runningRef.current && !stoppingRef.current && startsTurn(event)) {
            runningRef.current = true;
            setRunning(true);
            beginTurnTiming();
          }

          dispatch({ kind: "event", event });

          const liveTurn = turnStartRef.current > 0;
          if (liveTurn && event.type === "text" && event.text) {
            turnCharsRef.current += event.text.length;
            const now = Date.now();
            if (now - lastTpsTsRef.current > 150) {
              lastTpsTsRef.current = now;
              setTps(
                tokensPerSecond(turnCharsRef.current / 4, now - turnStartRef.current),
              );
            }
          }
          if (event.type === "usage" && event.usage) {
            outputTokensRef.current += event.usage.output_tokens ?? 0;
            if (liveTurn) {
              setTps(
                tokensPerSecond(
                  outputTokensRef.current - outputAtTurnStartRef.current,
                  Date.now() - turnStartRef.current,
                ),
              );
            }
          }
          if (
            event.type === "awaiting_input" ||
            event.type === "done" ||
            event.type === "error"
          ) {
            runningRef.current = false;
            stoppingRef.current = false;
            setRunning(false);
          }
        }
      } catch (e) {
        if (isAbortError(e)) return;
        if (genRef.current === gen) {
          dispatch({
            kind: "event",
            event: { type: "error", error: describeError(e, messages.current) } as ChatEvent,
          });
        }
      } finally {
        onTaken?.(false);
        if (genRef.current === gen) {
          setRunning(false);
          liveRef.current = false;
        }
      }
    },
    [beginTurnTiming],
  );

  const send = useCallback(
    async (text: string, attachments: StagedAttachment[] = []): Promise<boolean> => {
      const convo = conversation;
      const trimmed = text.trim();
      if (!convo || !convo.baseAgent) return false;
      const ready = attachments.filter((a) => a.status === "ready");
      if (!trimmed && ready.length === 0) return false;

      // Read before the user's message clears it. Files make it another message.
      const suggestionUsed = ready.length === 0 && trimmed === state.suggestion?.text;

      const sent: SentAttachment[] = ready.map((a) => ({
        name: a.name,
        kind: a.kind,
        dataUrl: a.dataUrl,
      }));
      dispatch({
        kind: "user",
        text: trimmed,
        attachments: sent.length ? sent : undefined,
      });
      if (convo.title === "New chat" && trimmed) {
        onChange({ title: titleFrom(trimmed) });
      }
      runningRef.current = true;
      stoppingRef.current = false;
      setRunning(true);
      beginTurnTiming();

      try {
        // Has the user changed the run's settings since it was started? The
        // steer path cannot carry a retune on this client, so a moved overlay
        // has to take the segments path — see below.
        const { set, cleared } = retunePayload(appliedConfigRef.current ?? {}, convo.config);
        const configMoved = Object.keys(set).length > 0 || cleared.length > 0;

        // Can the turn go to a live run as input? Text, or text and files can;
        // an image only goes to a new run.
        const asInput = runInputOf(trimmed, ready) !== null;
        // The turn for the live run `runId`: a document's original goes into
        // that run's inbox first, and the turn names it there.
        const inputFor = async (runId: string, signal?: AbortSignal) =>
          runInputOf(trimmed, ready, await keepOriginals(inboxPutApiOf(client), runId, ready, signal)) ?? trimmed;

        // Fast path: steer the live run (text, or text with files) so the
        // whole conversation stays under ONE run_id. A live run holds its
        // session, so a new run beside it is refused as session_busy. If the steer fails (the run
        // was reaped / went terminal since we attached), fall through to
        // continueSession, which resumes the session with a fresh run.
        //
        // Skipped when the overlay moved. Continuing the session costs one new
        // run_id under the same session — exactly what a FAILED steer already
        // does — and it is the only way this client can get the new settings to
        // the runtime. Silently steering instead would apply the old ones, which
        // is the defect the fork had: an edit that goes nowhere and says nothing.
        if (!configMoved && asInput && liveRef.current && runIdRef.current) {
          try {
            const runId = runIdRef.current;
            await client.sendRunInput(runId, await inputFor(runId), {
              ...(suggestionUsed && { suggestionUsed }),
              ...(!suggestions && { skipSuggestion: true }),
            });
            return true;
          } catch (e) {
            if (isAbortError(e)) return false;
            liveRef.current = false;
            console.warn("[chat] steer failed; resuming via continueSession", e);
          }
        }
        // Segments path: attachments, a changed overlay, or a fresh/resumed turn
        // (no live run to steer). continueSession replays the session
        // server-side into a new run.
        const segments = buildUserSegments(trimmed, ready);
        if (segments.length === 0) {
          setRunning(false);
          return false;
        }
        const gen = ++genRef.current;
        abortRef.current?.abort();
        const ac = new AbortController();
        abortRef.current = ac;
        // RFC DC per-run overrides, sent with EVERY new run: they live with the
        // run, so a session continued into a fresh run has to re-assert them.
        const overrides = {
          ...toRunOverrides(convo.config),
          ...toStartOnlyOptions(convo.config),
        };
        let stream: AsyncIterable<AgentEvent>;
        if (convo.sessionId) {
          // The session may already have a run this tab lost track of: a text
          // turn then goes to that run instead of failing as session_busy.
          stream = continueOrJoin(
            client,
            {
              sessionId: convo.sessionId,
              segments,
              interactive: true,
              signal: ac.signal,
              ...overrides,
            },
            asInput
              ? {
                  input: (runId) => inputFor(runId, ac.signal),
                  ...(configMoved && { overrides: toRunOverrides(convo.config) }),
                  ...(!suggestions && { skipSuggestion: true }),
                }
              : null,
          );
        } else {
          stream = client.runStreaming({
            agent: convo.baseAgent,
            segments,
            interactive: true,
            signal: ac.signal,
            ...overrides,
          });
        }
        appliedConfigRef.current = { ...convo.config };
        return await new Promise<boolean>((taken) => void consume(stream, gen, taken));
      } catch (e) {
        if (!isAbortError(e)) {
          setRunning(false);
          dispatch({
            kind: "event",
            event: { type: "error", error: describeError(e, messages.current) } as ChatEvent,
          });
        }
        return false;
      }
    },
    [conversation, client, onChange, consume, beginTurnTiming, state.suggestion, suggestions],
  );

  const cancel = useCallback(async () => {
    // Stop the CURRENT turn — the in-flight generation plus the tool calls it
    // started, including a blocked Interruption (RFC BH cancelTurn). The run
    // parks at awaiting_input with the session intact, so the next message
    // resumes it. This is the "Esc" gesture, NOT whole-run cancel (cancelAgent),
    // which would end the chat. cancelTurn keys on run_id — known live
    // (runIdRef) or from a reopened conversation (state.runId).
    const runId = runIdRef.current || state.runId || "";
    runningRef.current = false;
    stoppingRef.current = Boolean(runId);
    setRunning(false);
    if (!runId) {
      // Nothing started yet to stop on the server: just drop the stream.
      genRef.current++;
      abortRef.current?.abort();
      liveRef.current = false;
    } else {
      // Keep the live stream. The run outlives its turn, parked, and holds its
      // session until it ends: a continueSession now is refused 409
      // session_busy, so the next message has to steer this run, which needs
      // the stream still attached. A run that is gone ends its stream itself.
      try {
        await client.cancelTurn(runId, { reason: "operator cancelled" });
      } catch (e) {
        // 409 (not mid-turn / not interactive) or 404 (run gone): nothing to
        // stop — settle the UI anyway. Logged for devtools. No park follows
        // to clear stoppingRef, so clear it here or the next woken turn
        // would be hidden.
        stoppingRef.current = false;
        console.warn("[chat] cancelTurn failed", e);
      }
    }
    dispatch({ kind: "turnStopped" });
  }, [client, state.runId]);

  const [compacting, setCompacting] = useState(false);
  const compact = useCallback(async () => {
    if (!state.runId) return undefined;
    // compactRun 409s on a mid-turn run — callers gate this on awaitingInput.
    setCompacting(true);
    try {
      const r = await client.compactRun(state.runId);
      // On a real compaction, post the result to the transcript and refresh the
      // context gauge (the button only signals no-op/errors now).
      if (r?.compacted) {
        dispatch({ kind: "compacted", before: r.before_tokens, after: r.after_tokens });
      }
      return r;
    } finally {
      setCompacting(false);
    }
  }, [client, state.runId]);

  const resolveInterrupt = useCallback(
    async (answer: string) => {
      const intr = state.pendingInterrupt;
      if (!intr || !state.runId) return;
      await client.resolveInterrupt(state.runId, intr.interrupt_id, { answer });
      dispatch({ kind: "clearInterrupt" });
    },
    [client, state.runId, state.pendingInterrupt],
  );

  // Persist run/session ids back onto the conversation as they are announced.
  useEffect(() => {
    if (!conversation) return;
    const patch: Partial<Conversation> = {};
    if (state.sessionId && state.sessionId !== conversation.sessionId) {
      patch.sessionId = state.sessionId;
    }
    if (state.runId && state.runId !== conversation.runId) {
      patch.runId = state.runId;
    }
    if (Object.keys(patch).length) onChange(patch);
  }, [state.runId, state.sessionId, conversation, onChange]);

  // Conversation switch: tear down the old stream, reset, reload history
  // (re-attach to a live run, else read-only transcript). Keyed on id only.
  useEffect(() => {
    const convo = conversation;
    const gen = ++genRef.current;
    const load = ++loadRef.current;
    setLoadedId(null);
    abortRef.current?.abort();
    abortRef.current = null;
    runIdRef.current = "";
    liveRef.current = false;
    // Unknown, not empty: re-attaching to an existing run means we did not send
    // its overrides and cannot read them back, so the first send on this
    // conversation re-asserts the overlay rather than assuming it already holds.
    appliedConfigRef.current = null;
    outputTokensRef.current = 0;
    outputAtTurnStartRef.current = 0;
    turnStartRef.current = 0;
    thinkingActiveRef.current = false;
    setTps(0);
    setRunning(false);

    if (!convo) {
      dispatch({ kind: "reset" });
      return;
    }
    dispatch({
      kind: "reset",
      seed: { sessionId: convo.sessionId ?? null, runId: convo.runId ?? null },
    });

    if (!convo.sessionId) {
      setLoadedId(convo.id);
      return;
    }

    // Reload history from the transcript (role-aware: keeps user turns, skips
    // the system prompt), THEN re-attach to the session's live interactive run
    // (below) so follow-up turns steer the SAME run — keeping the whole
    // conversation under one run_id. Safe because we tail from the run's last
    // seq (no history replay) and the reducer ignores steer frames (so the
    // re-attach can't double user turns or leak the flattened system prompt).
    const ac = new AbortController();
    abortRef.current = ac;
    void (async () => {
      try {
        const t = await client.getTranscript(convo.sessionId!, { signal: ac.signal });
        if (genRef.current !== gen) return;
        for (const event of transcriptToEvents(t)) {
          dispatch({ kind: "event", event });
        }
        // Re-attach a genuinely-pending interrupt with its LIVE id (the
        // transcript's historical one is skipped — its id would be stale and
        // answering it 409s). Keyed on the run; best-effort.
        if (convo.runId) {
          const res = await client.listRunInterrupts(convo.runId, {
            status: "pending",
            signal: ac.signal,
          });
          if (genRef.current !== gen) return;
          const pending = res.interrupts[0];
          if (pending) {
            dispatch({
              kind: "event",
              event: {
                type: "interruption_pending",
                interruption: {
                  interrupt_id: pending.interrupt_id,
                  kind: pending.kind,
                  question: pending.question,
                  options: pending.options,
                  context: pending.context_data,
                  priority: pending.priority,
                  expires_at: pending.expires_at,
                },
              } as ChatEvent,
            });
          }

          // Re-attach so plain follow-ups STEER this run (one run_id per
          // session). Tail from the run's last seq so the rendered history
          // isn't replayed. consume() flips liveRef on: a parked run keeps the
          // stream open (→ steer path); a terminal run drains + ends, so liveRef
          // falls back off and the next send uses continueSession.
          runIdRef.current = convo.runId;
          void consume(
            client.streamRunByID(convo.runId, {
              fromSeq: lastSeqForRun(t.events, convo.runId),
              signal: ac.signal,
            }),
            gen,
          );
        }
      } catch (e) {
        if (!isAbortError(e) && genRef.current === gen) {
          dispatch({
            kind: "event",
            event: { type: "error", error: describeError(e, messages.current) } as ChatEvent,
          });
        }
      } finally {
        if (loadRef.current === load) setLoadedId(convo.id);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation?.id]);

  // Abort any live stream on unmount.
  useEffect(() => () => abortRef.current?.abort(), []);

  return {
    state,
    running,
    loaded: !!conversation && loadedId === conversation.id,
    tokensPerSec,
    send,
    cancel,
    compact,
    compacting,
    resolveInterrupt,
  };
}
