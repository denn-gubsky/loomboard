import { useEffect, useMemo, useState } from "react";
import { DecisionQuestionsEditor } from "./inspector/DecisionQuestionsEditor";
import { ANY_MODEL, questionFaults, type HandlerPatch } from "./lib/decision";
import { answerRows, percent, scoreText, type AnswerRow } from "./lib/decisionAnswer";
import type { JsonObject } from "./lib/model";
import { parseDefinition } from "./lib/teamJson";
import type { DecisionCallAnswer, DecisionModelInfo, WorkflowDataLayer } from "./types";
import { useWorkflowI18n } from "./i18n";
import type { WorkflowMessages } from "./i18n/en";

// The Decision lab (RFC EE item 1): try a decision's questions against a
// decision model before they go into a team.
//
// The operator writes what the questions are about (a JSON object) and the
// questions, picks a model, and asks. Each Ask is a real call: the runtime
// charges it to the caller and counts it against the caller's token budget.
//
// The lab keeps nothing. Its draft lives here for as long as the panel is
// open; a team cannot hold it (the runtime refuses a key it does not know),
// and once the questions are right they go into a Decision node — which is
// what "Use on <node>" does.

export interface DecisionLabSeed {
  /** The node the lab was opened on, if any. */
  nodeId?: string;
  questions?: JsonObject;
  about?: JsonObject;
}

export interface DecisionLabProps {
  decide: NonNullable<WorkflowDataLayer["decide"]>;
  listDecisionModels?: WorkflowDataLayer["listDecisionModels"];
  /** What the lab starts from: the selected Decision node's questions. */
  seed?: DecisionLabSeed;
  /** Write the lab's questions onto the node it was opened on. Absent: not offered. */
  onApply?: (questions: JsonObject) => void;
  onClose: () => void;
}

// What the lab starts from on no node. The keys are wire names; the text is
// sample data in the canvas's language.
const startQuestions = (s: WorkflowMessages["lab"]["sample"]): JsonObject => ({
  route: { type: "choice", instructions: s.instructions, criteria: { billing: s.billing, support: s.support } },
});
const startState = (s: WorkflowMessages["lab"]["sample"]) => JSON.stringify({ ticket: s.ticket }, null, 2);

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function DecisionLab({ decide, listDecisionModels, seed, onApply, onClose }: DecisionLabProps) {
  const { t } = useWorkflowI18n();
  const [questions, setQuestions] = useState<JsonObject>(() => (seed?.questions && Object.keys(seed.questions).length ? seed.questions : startQuestions(t.lab.sample)));
  // A node's `about` holds placeholders the walk fills ({{thread.output}},
  // ${var.*}); here they are literal text, for the operator to replace with a
  // sample.
  const [stateText, setStateText] = useState(() => (seed?.about ? JSON.stringify(seed.about, null, 2) : startState(t.lab.sample)));
  const [models, setModels] = useState<DecisionModelInfo[]>();
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [answer, setAnswer] = useState<DecisionCallAnswer>();
  // What the answer on screen was asked about: an edit after it makes it stale.
  const [asked, setAsked] = useState<string>();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!listDecisionModels) return;
    let cancelled = false;
    listDecisionModels()
      .then((list) => !cancelled && setModels(list))
      // Without the listing the default model is asked; nothing is blocked.
      .catch(() => !cancelled && setModels(undefined));
    return () => {
      cancelled = true;
    };
  }, [listDecisionModels]);

  const chosen = models?.find((m) => m.name === model) ?? models?.find((m) => m.default);
  const parsed = useMemo(() => parseDefinition(stateText, t), [stateText, t]);
  const stateError = parsed.ok ? undefined : t.teamFile.at(parsed.position.line, parsed.position.column, parsed.message);
  // Held to the chosen model's own limits, which a team's save is not: here
  // the call is about to be made.
  const faults = questionFaults(questions, chosen?.limits ?? ANY_MODEL);
  const print = JSON.stringify([model, stateText, questions]);
  const stale = answer !== undefined && asked !== print;

  const patch = (p: HandlerPatch) => {
    // The lab has questions and nothing else: route and threshold are a
    // node's, and the editor is told not to offer them.
    if (p.questions !== undefined) setQuestions(p.questions as JsonObject);
  };

  const ask = async () => {
    if (!parsed.ok || faults.length) return;
    setBusy(true);
    setError(undefined);
    try {
      const a = await decide({ ...(model ? { model } : {}), state: parsed.def, questions });
      setAnswer(a);
      setAsked(print);
    } catch (e) {
      setAnswer(undefined);
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(questions, null, 2));
      setCopied(true);
    } catch (e) {
      setError(t.canvas.copyFailed(msg(e)));
    }
  };

  return (
    <aside className="lb-wf-inspector lb-wf-lab" aria-label={t.canvas.lab}>
      <header className="lb-wf-lab__head">
        <strong>{t.canvas.lab}</strong>
        <span className="lb-wf-toolbar__spacer" />
        <button type="button" className="lb-wf-btn" onClick={onClose}>
          {t.teamFile.close}
        </button>
      </header>
      <p className="lb-wf-team__hint">
        {t.lab.hint}
      </p>

      <label className="lb-wf-field">
        <span className="lb-wf-field__label">{t.lab.model}</span>
        <select className="lb-wf-input" aria-label={t.lab.decisionModel} value={model} onChange={(e) => setModel(e.target.value)}>
          <option value="">{models?.find((m) => m.default) ? `${t.ownEditor.default} (${models.find((m) => m.default)!.name})` : t.ownEditor.default}</option>
          {(models ?? []).map((m) => (
            <option key={m.name} value={m.name}>
              {m.name}
              {m.served ? ` — ${m.served}` : ""}
            </option>
          ))}
        </select>
      </label>

      <label className="lb-wf-field">
        <span className="lb-wf-field__label">{t.lab.about}</span>
        <textarea
          className="lb-wf-input lb-wf-lab__state"
          aria-label={t.lab.aboutLabel}
          rows={6}
          spellCheck={false}
          value={stateText}
          onChange={(e) => setStateText(e.target.value)}
        />
      </label>
      {stateError && <div className="lb-wf-finding lb-wf-finding--error">{stateError}</div>}

      <DecisionQuestionsEditor handler={{ questions }} routing={false} limits={chosen?.limits} disabled={busy} onPatch={patch} />

      <div className="lb-wf-lab__actions">
        <button type="button" className="lb-wf-btn lb-wf-btn--primary" onClick={() => void ask()} disabled={busy || !parsed.ok || faults.length > 0}>
          {busy ? t.lab.asking : t.lab.ask}
        </button>
        <button type="button" className="lb-wf-btn" onClick={() => void copy()}>
          {copied ? t.lab.copied : t.lab.copy}
        </button>
        {onApply && seed?.nodeId && (
          <button
            type="button"
            className="lb-wf-btn"
            onClick={() => onApply(questions)}
            disabled={faults.length > 0}
            title={t.lab.useOnTitle}
          >
            {t.lab.useOn(seed.nodeId)}
          </button>
        )}
      </div>

      {error && (
        <div className="lb-wf-finding lb-wf-finding--error" role="alert">
          {error}
        </div>
      )}

      {answer && (
        <section className="lb-wf-lab__answer" aria-label={t.lab.answer} data-stale={stale || undefined}>
          <h3 className="lb-wf-team__title">{t.lab.answer}</h3>
          {stale && <p className="lb-wf-finding lb-wf-finding--info">{t.lab.stale}</p>}
          <p className="lb-wf-team__hint">
            {answer.model ?? t.canvas.decision.defaultModel}
            {answer.served_model ? ` (${answer.served_model})` : ""}
            {answer.usage ? ` · ${t.canvas.decision.usage(answer.usage.input_tokens ?? 0, answer.usage.output_tokens ?? 0)}` : ""}
          </p>
          {answerRows(answer).map((r) => (
            <AnswerView key={r.question} row={r} />
          ))}
          <p className="lb-wf-team__hint">
            {t.lab.notCalibrated}
          </p>
        </section>
      )}
    </aside>
  );
}

function Bar({ p }: { p: number }) {
  return (
    <span className="lb-wf-lab__bar" aria-hidden>
      <span style={{ width: `${Math.round(Math.min(1, Math.max(0, p)) * 100)}%` }} />
    </span>
  );
}

/** One question's answer: what was picked, and every probability behind it. */
export function AnswerView({ row }: { row: AnswerRow }) {
  const { t } = useWorkflowI18n();
  return (
    <div className="lb-wf-lab__row" data-testid={`answer-${row.question}`}>
      <code>{row.question}</code>
      {row.type === "choice" && (
        <>
          <span>
            {" "}
            → <strong>{row.choice}</strong>
          </span>
          <ul>
            {row.options.map((o) => (
              <li key={o.name}>
                <Bar p={o.probability} />
                {o.name} {percent(o.probability)}
              </li>
            ))}
          </ul>
        </>
      )}
      {row.type === "noul" && (
        <>
          <span>
            {" "}
            → {t.node.yes} {percent(row.yes)}
          </span>
          <ul>
            <li>
              <Bar p={row.yes} />
              {t.node.yes} {percent(row.yes)} · {t.node.no} {percent(1 - row.yes)}
            </li>
          </ul>
        </>
      )}
      {row.type === "score" && (
        <>
          <span> → {scoreText(row, t)}</span>
          <ul>
            {row.levels.map((l) => (
              <li key={l.position}>
                <Bar p={l.probability} />
                {l.position}
                {l.label ? ` ${l.label}` : ""} {percent(l.probability)}
              </li>
            ))}
          </ul>
        </>
      )}
      {row.type === "unknown" && <pre className="lb-wf-json">{JSON.stringify(row.raw, null, 2)}</pre>}
    </div>
  );
}
