import { useEffect, useRef } from "react";
import { Loader2, ScrollText } from "lucide-react";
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

  // Keep the latest output in view as it streams — but ONLY while pinned, so a
  // user reading earlier messages isn't dragged to the bottom on every delta.
  useEffect(() => {
    const el = containerRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, running, recap, compacting]);

  function onScroll() {
    const el = containerRef.current;
    if (!el) return;
    stickRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < STICK_THRESHOLD;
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

  if (messages.length === 0 && !waiting) {
    return (
      <div className="messages empty">
        <p className="chat-empty">{t.chat.empty}</p>
      </div>
    );
  }

  return (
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
  );
}
