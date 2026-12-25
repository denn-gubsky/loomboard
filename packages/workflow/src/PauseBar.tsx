import { useState } from "react";
import type { PauseAnswer, WalkPause } from "./types";
import { useWorkflowI18n } from "./i18n";

// The question a paused walk asks, above the graph: go on, start some of the
// waiting runs, or stop. It only sends the answer; that the walk went on is
// the stream's to say, so the bar stays until then.
//
// The pending prompts are other people's text (a channel message, a model's
// output): plain text only.

export interface PauseBarProps {
  pause: WalkPause;
  /** Answered, and the walk has not moved on yet. */
  sent: boolean;
  busy: boolean;
  error?: string;
  onAnswer: (answer: PauseAnswer) => void;
}

export function PauseBar({ pause, sent, busy, error, onAnswer }: PauseBarProps) {
  const { t, locale } = useWorkflowI18n();
  // Text while it is typed, so the field can be emptied; the count is always
  // one the runtime can act on.
  const [typed, setTyped] = useState("1");
  const count = Math.min(Math.max(1, Math.floor(Number(typed)) || 1), Math.max(1, pause.pending));
  const off = busy || sent;
  // Before an agent or parallel state the members start together.
  const staged = !pause.cap && (!pause.answers || pause.answers.includes("release"));
  const cap = pause.cap;
  const routes = cap && pause.answers?.includes("reroute") ? cap.rerouteTo : [];
  const [picked, setPicked] = useState("");
  const route = routes.includes(picked) ? picked : (routes[0] ?? "");
  const expires = pause.expiresAt ? new Date(pause.expiresAt) : undefined;

  return (
    <section className="lb-wf-pause" aria-label={t.pause.label} data-testid="pause-bar">
      <div className="lb-wf-pause__row">
        <strong>
          {!cap
            ? t.pause.title(pause.state, pause.pending, pause.waveSize)
            : cap.kind === "iteration"
              ? t.pause.stateCap(pause.state, cap.limit)
              : t.pause.takesCap(pause.state, cap.on ?? "", cap.to ?? "", cap.limit)}
        </strong>
        <button
          type="button"
          className="lb-wf-btn lb-wf-btn--primary"
          title={!cap ? t.pause.continueTitle : cap.kind === "iteration" ? t.pause.againStateTitle : t.pause.againTakeTitle}
          disabled={off}
          onClick={() => onAnswer({ action: "continue" })}
        >
          {cap ? t.pause.again : t.pause.continue}
        </button>
        {routes.length > 0 && (
          <>
            <select
              className="lb-wf-input lb-wf-pause__route"
              aria-label={t.pause.rerouteTo}
              value={route}
              disabled={off}
              onChange={(e) => setPicked(e.target.value)}
            >
              {routes.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="lb-wf-btn"
              title={t.pause.rerouteTitle}
              disabled={off || !route}
              onClick={() => onAnswer({ action: "reroute", state: route })}
            >
              {t.pause.reroute}
            </button>
          </>
        )}
        {staged && (
          <>
            <input
              type="number"
              className="lb-wf-input lb-wf-pause__count"
              aria-label={t.pause.howMany}
              min={1}
              max={Math.max(1, pause.pending)}
              value={typed}
              disabled={off}
              onChange={(e) => setTyped(e.target.value)}
              onBlur={() => setTyped(String(count))}
            />
            <button
              type="button"
              className="lb-wf-btn"
              title={t.pause.releaseTitle}
              disabled={off}
              onClick={() => onAnswer({ action: "release", count })}
            >
              {t.pause.release(count)}
            </button>
          </>
        )}
        <button type="button" className="lb-wf-btn" title={t.pause.abortTitle} disabled={off} onClick={() => onAnswer({ action: "abort" })}>
          {t.pause.abort}
        </button>
        {sent && <span role="status">{t.pause.sent}</span>}
      </div>
      {expires && !Number.isNaN(expires.getTime()) && (
        <div className="lb-wf-pause__note">{t.pause.expires(expires.toLocaleString(locale))}</div>
      )}
      {error && (
        <div className="lb-wf-finding lb-wf-finding--error" role="alert">
          {t.pause.failed(error)}
        </div>
      )}
      {(pause.prompts?.length || pause.text) && (
        <details className="lb-wf-pause__prompts">
          <summary>{t.pause.prompts}</summary>
          {pause.prompts?.length ? (
            <ul>
              {pause.prompts.map((p) => (
                <li key={p.index}>
                  <div className="lb-wf-runs__meta">
                    #{p.index + 1} · {p.agent}
                    {p.truncated ? ` · ${t.pause.cut}` : ""}
                  </div>
                  <pre className="lb-wf-runs__text">{p.message}</pre>
                </li>
              ))}
            </ul>
          ) : (
            <pre className="lb-wf-runs__text">{pause.text}</pre>
          )}
        </details>
      )}
    </section>
  );
}
