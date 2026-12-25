import { useEffect, useState } from "react";
import type { WalkRunRow } from "./lib/runs";
import { StaleReviewError, type HeldAnswer, type ReviewVerdict } from "./types";
import { useWorkflowI18n } from "./i18n";

// The verdict on a run held for review. Like the pause bar it only sends: the
// run leaving the hold is what takes this off the screen.
//
// With `readHeld` (loomcycle 1.192) the held answer is shown here, and the
// verdict names its round: if somebody else sent the answer back meanwhile,
// the runtime refuses the verdict, and the answer now held is read again.
//
// The answer is model output: plain text only.

export interface ReviewBarProps {
  /** The held run. */
  row: WalkRunRow;
  onVerdict: (runId: string, verdict: ReviewVerdict) => Promise<void>;
  /** Reads what the run is held on. Absent: no answer is shown here and the
   *  verdict names no round. */
  readHeld?: (runId: string) => Promise<HeldAnswer | null>;
  /** Show the held answer. Off where it is already on screen beside the bar
   *  (the run's conversation); its round is sent either way. Default true. */
  showAnswer?: boolean;
}

export function ReviewBar({ row, onVerdict, readHeld, showAnswer = true }: ReviewBarProps) {
  const { t } = useWorkflowI18n();
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string>();
  const [held, setHeld] = useState<HeldAnswer>();
  // Where the read of the held answer stands. A verdict goes without a round
  // only when there is none to name: no reader, or a runtime that says
  // nothing ("none"). While the read is under way or has failed, no verdict
  // is sent, since it would rule on an answer nobody here has read.
  const [read, setRead] = useState<"none" | "loading" | "failed" | "loaded">(readHeld ? "loading" : "none");
  const [stale, setStale] = useState(false);
  // Read again for each hold, after a verdict that came too late, and on retry.
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!readHeld) {
      setHeld(undefined);
      setRead("none");
      return;
    }
    let cancelled = false;
    setHeld(undefined);
    setRead("loading");
    readHeld(row.runId)
      .then((h) => {
        if (cancelled) return;
        setHeld(h ?? undefined);
        setRead(h ? "loaded" : "none");
      })
      .catch((e) => {
        if (cancelled) return;
        console.warn("[canvas] reading the held answer failed:", e);
        setRead("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [readHeld, row.runId, row.ts, again]);

  // A run sent back can be held again before the canvas saw it running. A
  // newer row that is still held is then a new hold, and needs a verdict.
  useEffect(() => setSent(false), [row.ts]);

  const send = async (verdict: ReviewVerdict) => {
    if (read === "loading" || read === "failed") return;
    setBusy(true);
    setError(undefined);
    setStale(false);
    try {
      await onVerdict(row.runId, held ? { ...verdict, round: held.round } : verdict);
      setSent(true);
      setFeedback("");
    } catch (e) {
      // The feedback stays: it was written about an answer that has changed,
      // and the person decides what of it still holds.
      if (e instanceof StaleReviewError) {
        setStale(true);
        setAgain((n) => n + 1);
      } else setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const off = busy || sent || read === "loading" || read === "failed";
  const text = feedback.trim();

  return (
    <div className="lb-wf-review" role="group" aria-label={t.review.label(row.agent)} data-testid={`review-${row.runId}`}>
      {showAnswer && held && (
        <>
          <div className="lb-wf-runs__meta">{t.review.heldAnswer(held.round)}</div>
          <pre className="lb-wf-runs__text lb-wf-review__answer" data-testid={`held-${row.runId}`}>
            {held.answer || `(${t.runs.noAnswer})`}
          </pre>
        </>
      )}
      {read === "failed" && (
        <div className="lb-wf-finding lb-wf-finding--error" role="alert">
          {t.review.readFailed}{" "}
          <button type="button" className="lb-wf-btn" onClick={() => setAgain((n) => n + 1)}>
            {t.review.readAgain}
          </button>
        </div>
      )}
      {stale && (
        <div className="lb-wf-finding lb-wf-finding--info" role="alert">
          {t.review.stale}
        </div>
      )}
      <textarea
        className="lb-wf-input lb-wf-review__feedback"
        rows={2}
        aria-label={t.review.feedback}
        placeholder={t.review.feedbackPlaceholder}
        value={feedback}
        disabled={off}
        onChange={(e) => setFeedback(e.target.value)}
      />
      <div className="lb-wf-review__actions">
        <button
          type="button"
          className="lb-wf-btn lb-wf-btn--primary"
          title={t.review.approveTitle}
          disabled={off}
          onClick={() => void send({ action: "approve" })}
        >
          {t.review.approve}
        </button>
        {/* Never sent without feedback: to the runtime that is a plain
            rejection, which ends the run. */}
        <button
          type="button"
          className="lb-wf-btn"
          title={t.review.sendBackTitle}
          disabled={off || !text}
          onClick={() => void send({ action: "sendBack", feedback: text })}
        >
          {t.review.sendBack}
        </button>
        <button type="button" className="lb-wf-btn" title={t.review.rejectTitle} disabled={off} onClick={() => void send({ action: "reject" })}>
          {t.review.reject}
        </button>
      </div>
      {sent && (
        <div className="lb-wf-runs__meta" role="status">
          {t.review.sent}
        </div>
      )}
      {error && (
        <div className="lb-wf-finding lb-wf-finding--error" role="alert">
          {t.review.failed(error)}
        </div>
      )}
    </div>
  );
}
