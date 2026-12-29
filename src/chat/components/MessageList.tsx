import { useEffect, useRef, useState } from "react";
import { ArrowDown, Loader2, ScrollText } from "lucide-react";
import type { ChatMessage } from "../lib/eventReducer";
import Message from "./Message";
import TypingIndicator from "./TypingIndicator";
import { useI18n } from "../i18n";

interface Props {
  messages: ChatMessage[];
  running: boolean;
  /** Stored recap summary of the conversation, shown as a ghost note at the
   *  BOTTOM — the transcript autoscrolls to the tail on open, so a top note is
   *  never seen. */
  recap?: string;
  /** True while a compaction request is in flight — shows a progress note. */
  compacting?: boolean;
  /** The conversation's agent, named on the pages it publishes. */
  agent?: string;
}

// How close to the bottom (px) still counts as "pinned" — a small slack so a
// sub-pixel/last-line gap doesn't unstick us.
const STICK_THRESHOLD = 80;

const atBottom = (el: HTMLElement) => el.scrollHeight - el.scrollTop - el.clientHeight < STICK_THRESHOLD;

export default function MessageList({
  messages,
  running,
  recap,
  compacting,
  agent,
}: Props) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  // Whether we're following the tail. Starts pinned; set false the moment the
  // user scrolls up so streaming output can't yank them back down, true again
  // when they scroll back to the bottom.
  const stickRef = useRef(true);
  // Whether the tail is out of view, for the "jump to latest" button. Measured
  // apart from stickRef: content can grow past the view (an image loading)
  // while we are still following.
  const [away, setAway] = useState(false);
  // A jump's smooth scroll passes positions that are not the bottom. It keeps
  // following, so output arriving meanwhile does not leave it short.
  const jumpingRef = useRef(false);
  const lastTopRef = useRef(0);

  // Keep the latest output in view as it streams — but ONLY while pinned, so a
  // user reading earlier messages isn't dragged to the bottom on every delta.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (stickRef.current) el.scrollTop = el.scrollHeight;
    setAway(!atBottom(el));
  }, [messages, running, recap, compacting]);

  function onScroll() {
    const el = containerRef.current;
    if (!el) return;
    const bottom = atBottom(el);
    // Arrived, or the user turned back up mid-jump.
    if (bottom || el.scrollTop < lastTopRef.current) jumpingRef.current = false;
    lastTopRef.current = el.scrollTop;
    stickRef.current = bottom || jumpingRef.current;
    setAway(!bottom);
  }

  function jumpToLatest() {
    const el = containerRef.current;
    if (!el) return;
    stickRef.current = true;
    jumpingRef.current = true;
    lastTopRef.current = el.scrollTop;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: still ? "auto" : "smooth" });
  }

  // Show the waiting indicator until the agent produces visible output.
  const last = messages[messages.length - 1];
  const waiting =
    running &&
    (!last ||
      last.role === "user" ||
      last.role === "channel" ||
      (last.role === "assistant" &&
        last.status === "streaming" &&
        last.parts.length === 0));

  // Sizes also change with no new message and no scroll: an image loads, the
  // user opens a tool card, the pane is resized or shown.
  const empty = messages.length === 0 && !waiting;
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setAway(!atBottom(el)));
    ro.observe(el);
    for (const child of el.children) ro.observe(child);
    return () => ro.disconnect();
  }, [empty, messages.length, waiting, compacting, recap]);

  if (empty) {
    return (
      <div className="messages empty">
        <p className="chat-empty">{t.chat.empty}</p>
      </div>
    );
  }

  return (
    <>
      <div className="messages" ref={containerRef} onScroll={onScroll}>
        {messages.map((m, i) => (
          <Message key={i} message={m} speechKey={String(i)} agent={agent} />
        ))}
        {waiting && <TypingIndicator />}
        {compacting && (
          <div className="compacting-note" role="status">
            <Loader2 size={13} className="spin" /> {t.compact.running}
          </div>
        )}
        {recap && (
          <div className="ghost-recap" role="note">
            <span className="ghost-recap-head">
              <ScrollText size={13} /> {t.chat.recap}
            </span>
            <p className="ghost-recap-body">{recap}</p>
          </div>
        )}
      </div>
      {away && (
        <div className="jump-latest-row">
          <button
            type="button"
            className="jump-latest"
            onClick={jumpToLatest}
            title={t.chat.jumpToLatest}
            aria-label={t.chat.jumpToLatest}
          >
            <ArrowDown size={18} />
          </button>
        </div>
      )}
    </>
  );
}
