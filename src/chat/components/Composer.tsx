import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import {
  Send,
  Square,
  Paperclip,
  X,
  Loader2,
  FileText,
  AlertCircle,
  Volume2,
} from "lucide-react";
import {
  classify,
  isDocx,
  isPdf,
  MAX_FILE_BYTES,
  type StagedAttachment,
} from "../lib/attachments";
import {
  attachmentBudget,
  estimateImageTokens,
  estimateTextTokens,
} from "../lib/attachmentBudget";
import { navigateHistory, noHistoryNav } from "../lib/inputHistory";
import { insertTranscript } from "../lib/voiceInput";
import { SEND_DELAY_MS } from "../lib/pushToTalk";
import type { VoiceInput } from "../hooks/useVoiceInput";
import { MicButton, VoiceLanguage, VoiceStatus } from "./MicButton";
import { useI18n } from "../i18n";

interface Props {
  disabled: boolean;
  running: boolean;
  /** maxContextTokens − contextTokens, or null when the window is unknown. */
  freeTokens: number | null;
  /** Prior user inputs (oldest first) for terminal-style ↑/↓ recall. */
  history: string[];
  /** Conversation id — changes reset the history cursor on chat switch. */
  historyKey?: string;
  /** Seed the input on first mount (the host may pre-fill a task to review). */
  initialText?: string;
  /** `origin.voice`: the draft holds a voice transcript (RFC FX §7.3). */
  onSend: (text: string, attachments: StagedAttachment[], origin: { voice: boolean }) => void;
  onStop: () => void;
  placeholder?: string;
  /** The user's likely next message (RFC IS), shown in the empty input until
   *  they take it, type, or press Esc. A new object is a new suggestion. */
  suggestion?: { text: string } | null;
  /** Voice input (RFC FX), null where loomcycle does not offer it. */
  voice?: VoiceInput | null;
  /** Voice conversation mode's toggle: replies to voice messages are read
   *  aloud. Absent where the chat cannot both hear and speak. */
  voiceReplies?: { on: boolean; onToggle(): void } | null;
}

/** What <Chat> may do to the draft from outside. */
export interface ComposerHandle {
  /** Put a voice transcript into the draft at the caret. With `send` (the
   *  user held the mic to talk) the draft is sent after SEND_DELAY_MS unless
   *  they cancel, click or type first; otherwise they read and send it
   *  (RFC FX D2). */
  insert(text: string, opts?: { send?: boolean }): void;
}

/** Pasted screenshots arrive as unnamed File blobs; give them a stable name so
 *  the chip and downstream classify() have something to show/inspect. */
function ensureNamed(f: File): File {
  if (f.name) return f;
  const sub = (f.type.split("/")[1] || "bin").replace("jpeg", "jpg");
  return new File([f], `pasted-${Date.now()}.${sub}`, { type: f.type });
}

let seq = 0;
const nextId = () => `att_${++seq}`;

function AttChip({
  att,
  onRemove,
}: {
  att: StagedAttachment;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className={`att-chip ${att.status}`} title={att.error ?? att.name}>
      {att.kind === "image" && att.dataUrl ? (
        <img className="att-thumb" src={att.dataUrl} alt={att.name} />
      ) : (
        <FileText size={16} className="att-icon" />
      )}
      <span className="att-name">{att.name}</span>
      {att.status === "processing" && <Loader2 size={13} className="spin" />}
      {att.status === "error" && <AlertCircle size={13} className="att-err" />}
      <button className="att-x" onClick={onRemove} title={t.composer.removeAttachment} type="button">
        <X size={13} />
      </button>
    </div>
  );
}

export default forwardRef<ComposerHandle, Props>(function Composer({
  disabled,
  running,
  freeTokens,
  history,
  historyKey,
  initialText,
  onSend,
  onStop,
  placeholder,
  suggestion,
  voice,
  voiceReplies,
}, ref) {
  const { t, locale } = useI18n();
  // Seed once on mount; the user edits/sends from there (a later switch to a
  // different pre-filled chat remounts via the host's React key).
  const [text, setText] = useState(initialText ?? "");
  const [atts, setAtts] = useState<StagedAttachment[]>([]);
  const [dragging, setDragging] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const histRef = useRef(noHistoryNav);
  // Whether the draft holds a voice transcript: kept through edits, dropped
  // when the draft is emptied, replaced from history, or sent.
  const fromVoice = useRef(false);
  // When a held take's transcript is sent, or null when nothing is pending.
  const [sendAt, setSendAt] = useState<number | null>(null);
  const cancelSend = () => setSendAt(null);
  // The suggestion the user typed over or closed: it does not come back.
  const [dismissed, setDismissed] = useState<Props["suggestion"]>(null);
  const offered =
    suggestion && suggestion !== dismissed && !disabled && text === "" && atts.length === 0 ? suggestion.text : null;

  useImperativeHandle(ref, () => ({
    insert(transcript, opts) {
      const ta = taRef.current;
      const end = ta ? ta.selectionEnd : text.length;
      const start = ta ? ta.selectionStart : end;
      const next = insertTranscript(text, start, end, transcript);
      setText(next.text);
      histRef.current = noHistoryNav;
      fromVoice.current = true;
      // Only a draft the composer could send now: not while it is disabled or
      // still reading an attachment. A running turn is fine — Enter steers it.
      const canSend = !disabled && !atts.some((a) => a.status === "processing");
      setSendAt(opts?.send && canSend ? Date.now() + SEND_DELAY_MS : null);
      requestAnimationFrame(() => {
        const t = taRef.current;
        if (!t) return;
        t.focus();
        t.selectionStart = t.selectionEnd = next.caret;
      });
    },
  }), [text, disabled, atts]);

  // Reset the recall cursor when switching conversations (history is per-chat),
  // and never send a pending transcript into the conversation switched to.
  useEffect(() => {
    histRef.current = noHistoryNav;
    setSendAt(null);
    fromVoice.current = false;
  }, [historyKey]);

  // The timed send reads the draft as it is when the window closes.
  const submitRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    if (sendAt === null) return;
    const id = setTimeout(() => submitRef.current(), Math.max(0, sendAt - Date.now()));
    return () => clearTimeout(id);
  }, [sendAt]);

  // Esc stops the send. Captured on window so the chat's own Escape (which
  // stops a running turn) does not also fire.
  useEffect(() => {
    if (sendAt === null) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setSendAt(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [sendAt]);

  function patch(id: string, p: Partial<StagedAttachment>) {
    setAtts((prev) => prev.map((a) => (a.id === id ? { ...a, ...p } : a)));
  }

  async function processFile(file: File) {
    const kind = classify(file);
    const id = nextId();
    if (!kind) {
      setAtts((prev) => [
        ...prev,
        { id, name: file.name, size: file.size, kind: "text", status: "error", error: t.composer.unsupportedFile, estTokens: 0 },
      ]);
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setAtts((prev) => [
        ...prev,
        { id, name: file.name, size: file.size, kind, status: "error", error: t.composer.fileTooLarge, estTokens: 0 },
      ]);
      return;
    }
    setAtts((prev) => [
      ...prev,
      { id, name: file.name, size: file.size, kind, status: "processing", estTokens: 0 },
    ]);
    try {
      // Lazy-load the heavy extractors so pdf.js/mammoth stay out of the
      // initial bundle — they load only when a file is actually attached.
      if (kind === "image") {
        const { resampleImage } = await import("../lib/image");
        const img = await resampleImage(file);
        patch(id, {
          status: "ready",
          mediaType: img.mediaType,
          data: img.data,
          dataUrl: img.dataUrl,
          width: img.width,
          height: img.height,
          estTokens: estimateImageTokens(img.width, img.height),
        });
      } else {
        const { extractText } = await import("../lib/extract");
        const extracted = await extractText(file);
        if (!extracted.trim()) {
          patch(id, { status: "error", error: t.composer.noTextFound });
          return;
        }
        patch(id, {
          status: "ready",
          text: extracted,
          estTokens: estimateTextTokens(extracted),
          ...((isPdf(file) || isDocx(file)) && { original: file }),
        });
      }
    } catch (e) {
      patch(id, { status: "error", error: e instanceof Error ? e.message : t.composer.readFailed });
    }
  }

  function addFiles(files: FileList | null) {
    if (!files) return;
    for (const f of Array.from(files)) void processFile(f);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (!disabled) addFiles(e.dataTransfer.files);
  }

  // Insert images/files pasted from the clipboard (e.g. a screenshot). Only
  // consume `file` items so pasting plain text stays untouched.
  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    if (disabled) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.kind === "file") {
        const f = it.getAsFile();
        if (f) files.push(ensureNamed(f));
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      for (const f of files) void processFile(f);
    }
  }

  const ready = atts.filter((a) => a.status === "ready");
  const processing = atts.some((a) => a.status === "processing");
  const readyTokens = ready.reduce((s, a) => s + a.estTokens, 0);
  const budget = attachmentBudget(readyTokens, freeTokens);

  function submit() {
    setSendAt(null);
    if (disabled || processing) return;
    if (!text.trim() && ready.length === 0) return;
    onSend(text, ready, { voice: fromVoice.current });
    fromVoice.current = false;
    setText("");
    setAtts([]);
    histRef.current = noHistoryNav;
  }
  submitRef.current = submit;

  // Recall a history entry and drop the caret at the end so the next keystroke
  // edits (rather than re-triggering) it.
  function recall(dir: "up" | "down") {
    const r = navigateHistory(history, histRef.current, dir, text);
    histRef.current = r.state;
    setText(r.value);
    fromVoice.current = false;
    requestAnimationFrame(() => {
      const ta = taRef.current;
      if (ta) ta.selectionStart = ta.selectionEnd = ta.value.length;
    });
  }

  // Put the suggestion in the input. Sending it stays a separate step.
  function takeSuggestion(value: string) {
    setText(value);
    fromVoice.current = false;
    histRef.current = noHistoryNav;
    requestAnimationFrame(() => {
      const ta = taRef.current;
      if (!ta) return;
      ta.focus();
      ta.selectionStart = ta.selectionEnd = ta.value.length;
    });
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Any key in the input means the user is working on the text: the timed
    // send stops (Enter still sends, at once).
    cancelSend();
    if (offered && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
      if (e.key === "Tab" || e.key === "ArrowRight") {
        e.preventDefault();
        takeSuggestion(offered);
        return;
      }
      if (e.key === "Escape") {
        // This Escape is spent: a host's window listener (the board's chat
        // overlay) would close the chat with it.
        e.preventDefault();
        e.stopPropagation();
        setDismissed(suggestion);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
      return;
    }
    // ↑/↓ recall like a terminal. Enter history from the caret's top edge, then
    // keep stepping while navigating — so plain single-line recall flows, but a
    // fresh multi-line draft still moves the caret normally.
    const ta = e.currentTarget;
    const collapsed = ta.selectionStart === ta.selectionEnd;
    const navigating = histRef.current.index > 0;
    if (
      e.key === "ArrowUp" &&
      history.length &&
      collapsed &&
      (ta.selectionStart === 0 || navigating)
    ) {
      e.preventDefault();
      recall("up");
    } else if (e.key === "ArrowDown" && collapsed && navigating) {
      e.preventDefault();
      recall("down");
    } else if (e.key === "Escape" && navigating) {
      // Bail out of recall, restoring the draft that was being typed.
      e.preventDefault();
      const { draft } = histRef.current;
      histRef.current = noHistoryNav;
      setText(draft);
    }
  }

  return (
    <div
      className={dragging ? "composer-wrap dragging" : "composer-wrap"}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      {atts.length > 0 && (
        <div className="att-strip">
          {atts.map((a) => (
            <AttChip
              key={a.id}
              att={a}
              onRemove={() => setAtts((prev) => prev.filter((x) => x.id !== a.id))}
            />
          ))}
        </div>
      )}

      {!budget.ok && budget.cap != null && (
        <div className="att-warn">
          <AlertCircle size={14} />
          {t.composer.overBudget(readyTokens.toLocaleString(locale), budget.cap.toLocaleString(locale))}
        </div>
      )}

      {voice && <VoiceStatus voice={voice} sendAt={sendAt} onCancelSend={cancelSend} />}

      <div className="composer">
        {/* A <label> wrapping a visually-hidden input opens the native file
            dialog on click in every browser — more robust than calling
            inputRef.click() on a display:none input, which silently no-ops in
            some browsers. */}
        <label
          className={disabled ? "att-btn disabled" : "att-btn"}
          title={t.composer.attach}
        >
          <Paperclip size={18} />
          <input
            className="att-input"
            type="file"
            multiple
            disabled={disabled}
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        {voice && (
          // The language sits under the mic, not beside it: the row's width
          // belongs to the input.
          <div className="mic-stack">
            <MicButton voice={voice} disabled={disabled} sendAt={sendAt} onCancelSend={cancelSend} />
            <VoiceLanguage voice={voice} />
          </div>
        )}
        {voice && voiceReplies && (
          <button
            type="button"
            className={voiceReplies.on ? "voice-replies on" : "voice-replies"}
            onClick={voiceReplies.onToggle}
            aria-pressed={voiceReplies.on}
            aria-label={t.composer.voiceRepliesOff}
            title={voiceReplies.on ? t.composer.voiceRepliesOn : t.composer.voiceRepliesOff}
          >
            <Volume2 size={16} />
          </button>
        )}
        <textarea
          ref={taRef}
          className="composer-input"
          value={text}
          onChange={(e) => {
            cancelSend();
            if (!e.target.value.trim()) fromVoice.current = false;
            setText(e.target.value);
            if (e.target.value) setDismissed(suggestion);
            histRef.current = noHistoryNav; // typing exits recall
          }}
          onKeyDown={onKeyDown}
          onPointerDown={cancelSend}
          onPaste={onPaste}
          placeholder={offered ?? placeholder ?? t.composer.placeholder}
          rows={1}
          disabled={disabled}
        />
        {offered && (
          // Says which key takes it, and is the way to take it by touch.
          <button
            type="button"
            className="composer-suggest"
            onClick={() => takeSuggestion(offered)}
            title={t.composer.useSuggestion}
            aria-label={`${t.composer.useSuggestion}: ${offered}`}
          >
            Tab
          </button>
        )}
        {running ? (
          <button className="composer-btn stop" onClick={onStop} title={t.composer.stop} type="button">
            <Square size={16} />
          </button>
        ) : (
          <button
            className="composer-btn"
            onClick={submit}
            disabled={disabled || processing || (!text.trim() && ready.length === 0)}
            title={t.composer.send}
            type="button"
          >
            {processing ? <Loader2 size={16} className="spin" /> : <Send size={16} />}
          </button>
        )}
      </div>
    </div>
  );
});
