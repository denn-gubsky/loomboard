import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { isTerminal, type WalkRunRow } from "./lib/runs";
import { HoldBar } from "./HoldBar";
import type { RunLine, WorkflowDataLayer } from "./types";
import { useWorkflowI18n } from "./i18n";

// The canvas's own conversation with one member of a walk: what it has said,
// and a box to write to it. Made for a member stopped at the end of its turn
// (HoldBar): a person adds what it was missing or corrects it, the member
// answers and stops again, and "Let it go" sends the walk on.
//
// Small on purpose. It shows text, tool names and notices, and sends text: no
// attachments, no voice, no rendering of markup. A host with a chat of its
// own gives that one to the canvas (`renderRunChat`): the canvas then opens
// that one everywhere, and this card is never shown.
//
// What the agent wrote is model output, and what a tool returned is anybody's:
// every line is rendered as text.
//
// Nothing here is assumed from a click. A sent message appears when the run's
// own conversation carries it.

export interface MemberChatProps {
  /** The member the conversation is with. */
  row: WalkRunRow;
  /** Its whole conversation so far, re-sent as it grows. */
  watch: NonNullable<WorkflowDataLayer["watchRunChat"]>;
  send: NonNullable<WorkflowDataLayer["sendRunMessage"]>;
  /** Stop the member, or let it go, from here. */
  holdRun?: WorkflowDataLayer["holdRun"];
  /** Cut off its turn, once asked to stop. */
  stopRun?: WorkflowDataLayer["stopRunTurn"];
  onClose?: () => void;
}

export function MemberChat({ row, watch, send, holdRun, stopRun, onClose }: MemberChatProps) {
  const { t } = useWorkflowI18n();
  const [lines, setLines] = useState<RunLine[]>();
  const [failed, setFailed] = useState<string>();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  // Lines on screen when the last message went out: until there are more, the
  // message has not been seen in the conversation.
  const [sentAt, setSentAt] = useState<number>();
  const [error, setError] = useState<string>();
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLines(undefined);
    setFailed(undefined);
    return watch(
      row.runId,
      (next) => setLines(next),
      (e) => setFailed(e instanceof Error ? e.message : String(e)),
    );
  }, [watch, row.runId]);

  const count = lines?.length ?? 0;
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
    if (sentAt !== undefined && count > sentAt) setSentAt(undefined);
  }, [count, sentAt]);

  const over = isTerminal(row.status);
  const parked = row.awaited === "input";
  const message = text.trim();

  const submit = async () => {
    if (!message || busy || over) return;
    setBusy(true);
    setError(undefined);
    try {
      await send(row.runId, message);
      setText("");
      setSentAt(count);
    } catch (e) {
      // The text stays in the box: it was not delivered.
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void submit();
    }
  };

  return (
    <section className="lb-wf-chat nodrag nowheel" aria-label={t.chat.label(row.agent)} data-testid={`chat-${row.runId}`}>
      <header className="lb-wf-chat__head">
        <strong title={row.agent}>{row.agent}</strong>
        {row.state && <span className="lb-wf-runs__where">{row.state}</span>}
        <span className="lb-wf-runs__meta">{over ? t.chat.over : parked ? t.chat.parked : t.chat.working}</span>
        <span className="lb-wf-toolbar__spacer" />
        {onClose && (
          <button type="button" className="lb-wf-btn" aria-label={t.chat.close} title={t.chat.close} onClick={onClose}>
            ×
          </button>
        )}
      </header>
      <div className="lb-wf-chat__lines" role="log" aria-label={t.chat.log}>
        {failed ? (
          <div className="lb-wf-finding lb-wf-finding--error" role="alert">
            {t.chat.readFailed(failed)}
          </div>
        ) : !lines ? (
          <p className="lb-wf-team__hint">{t.chat.loading}</p>
        ) : !lines.length ? (
          <p className="lb-wf-team__hint">{t.chat.empty}</p>
        ) : (
          lines.map((l, i) => (
            <div key={i} className={`lb-wf-chat__line lb-wf-chat__line--${l.role} lb-wf-chat__line--${l.kind}`}>
              {l.text}
            </div>
          ))
        )}
        <div ref={end} />
      </div>
      {holdRun && <HoldBar row={row} onHold={holdRun} onStop={stopRun} />}
      {!over && (
        <div className="lb-wf-chat__compose">
          <textarea
            className="lb-wf-input lb-wf-chat__input"
            rows={2}
            aria-label={t.chat.message}
            placeholder={parked ? t.chat.placeholderParked : t.chat.placeholderWorking}
            value={text}
            disabled={busy}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKey}
          />
          <button type="button" className="lb-wf-btn lb-wf-btn--primary" title={t.chat.sendTitle} disabled={busy || !message} onClick={() => void submit()}>
            {t.chat.send}
          </button>
        </div>
      )}
      {sentAt !== undefined && !error && (
        <div className="lb-wf-runs__meta lb-wf-chat__status" role="status">
          {t.chat.sent}
        </div>
      )}
      {error && (
        <div className="lb-wf-finding lb-wf-finding--error" role="alert">
          {t.chat.failed(error)}
        </div>
      )}
    </section>
  );
}
