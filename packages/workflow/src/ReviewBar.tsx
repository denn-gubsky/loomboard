import { useEffect, useState } from "react";
import type { WalkRunRow } from "./lib/runs";
import type { ReviewVerdict } from "./types";
import { useWorkflowI18n } from "./i18n";

// The verdict on a run held for review. Like the pause bar it only sends: the
// run leaving the hold is what takes this off the screen.

export interface ReviewBarProps {
  /** The held run. */
  row: WalkRunRow;
  onVerdict: (runId: string, verdict: ReviewVerdict) => Promise<void>;
}

export function ReviewBar({ row, onVerdict }: ReviewBarProps) {
  const { t } = useWorkflowI18n();
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string>();

  // A run sent back can be held again before the canvas saw it running. A
  // newer row that is still held is then a new hold, and needs a verdict.
  useEffect(() => setSent(false), [row.ts]);

  const send = async (verdict: ReviewVerdict) => {
    setBusy(true);
    setError(undefined);
    try {
      await onVerdict(row.runId, verdict);
      setSent(true);
      setFeedback("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const off = busy || sent;
  const text = feedback.trim();

  return (
    <div className="lb-wf-review" role="group" aria-label={t.review.label(row.agent)} data-testid={`review-${row.runId}`}>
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
