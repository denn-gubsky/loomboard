import { useEffect, useState, type ReactNode } from "react";
import { rowPhase, visitNumbers, waitingNote, type WalkRunRow } from "../lib/runs";
import { ReviewBar } from "../ReviewBar";
import { HoldBar } from "../HoldBar";
import type { HeldAnswer, ReviewVerdict, RunDetail, RunPrompt } from "../types";
import { useWorkflowI18n } from "../i18n";

// The runs a selected state started in this walk (RFC CZ M3b, C13).
//
// Read from the RUN, not from a canvas cache: the list comes from the walk
// view (status and identity only), and a run's answer and prompt are read
// from the run itself when its row is opened — so what is shown is what the
// runtime stored, and a reload shows the same.
//
// Model output is UNTRUSTED: it is rendered as plain text in a <pre>, never as
// markup (CLAUDE.md security rule 7).

export interface RunsPanelProps {
  rows: WalkRunRow[];
  readRun?: (runId: string) => Promise<RunDetail>;
  readRunPrompt?: (runId: string) => Promise<RunPrompt>;
  /** In place of the runs, for a node that starts none by design (a decision
   *  state): what can be said about it in this walk. */
  noRuns?: ReactNode;
  /** The runs a run started itself — its sub-agents — oldest first. Absent:
   *  none are shown. */
  childrenOf?: (runId: string) => WalkRunRow[];
  /** Rule on a held run. Absent: a held run is only shown. */
  reviewRun?: (runId: string, verdict: ReviewVerdict) => Promise<void>;
  /** Stop a member at the end of its turn, or let it go. Absent: no such
   *  control. Offered on the state's own runs, not on their sub-agents. */
  holdRun?: (runId: string, hold: boolean) => Promise<void>;
  /** Open the canvas's conversation with a member. */
  chatRun?: (runId: string) => void;
  /** What a held run waits on, shown with its verdict controls. */
  readHeldAnswer?: (runId: string) => Promise<HeldAnswer | null>;
  /** A run picked elsewhere: its row is opened. A new object opens it again. */
  focusRun?: { runId: string };
}

export function RunsPanel({ rows, readRun, readRunPrompt, noRuns, childrenOf, reviewRun, holdRun, chatRun, readHeldAnswer, focusRun }: RunsPanelProps) {
  const { t } = useWorkflowI18n();
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    if (focusRun) setOpen(focusRun.runId);
  }, [focusRun]);
  const visits = visitNumbers(rows);
  const revisited = new Set(visits.values()).size > 1;
  if (!rows.length) {
    return (
      <section className="lb-wf-runs">
        <h3 className="lb-wf-team__title">{t.runs.title}</h3>
        {noRuns ?? <p className="lb-wf-team__hint">{t.runs.none}</p>}
      </section>
    );
  }
  return (
    <section className="lb-wf-runs" aria-label={t.runs.title}>
      <h3 className="lb-wf-team__title">{t.runs.title}</h3>
      <ul className="lb-wf-runs__list">
        {rows.map((r) => {
          const where = [
            revisited && visits.has(r.runId) ? t.runs.visit(visits.get(r.runId)!) : "",
            r.waveIndex !== undefined ? `#${r.waveIndex + 1}` : "",
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <RunRow key={r.runId} row={r} where={where} open={open} setOpen={setOpen} readRun={readRun} readRunPrompt={readRunPrompt} childrenOf={childrenOf} reviewRun={reviewRun} holdRun={holdRun} chatRun={chatRun} readHeldAnswer={readHeldAnswer} depth={0} />
          );
        })}
      </ul>
    </section>
  );
}

/** How deep sub-agents are drawn. The runtime nests them at most 3 levels;
 *  the bound also ends a cycle a bad listing could describe. */
const MAX_DEPTH = 4;

/** One run, and under it the sub-agents it started. */
function RunRow({
  row: r,
  where,
  open,
  setOpen,
  readRun,
  readRunPrompt,
  childrenOf,
  reviewRun,
  holdRun,
  chatRun,
  readHeldAnswer,
  depth,
}: {
  row: WalkRunRow;
  where?: string;
  open: string | null;
  setOpen: (f: (o: string | null) => string | null) => void;
  readRun?: (runId: string) => Promise<RunDetail>;
  readRunPrompt?: (runId: string) => Promise<RunPrompt>;
  childrenOf?: (runId: string) => WalkRunRow[];
  reviewRun?: (runId: string, verdict: ReviewVerdict) => Promise<void>;
  holdRun?: (runId: string, hold: boolean) => Promise<void>;
  chatRun?: (runId: string) => void;
  readHeldAnswer?: (runId: string) => Promise<HeldAnswer | null>;
  depth: number;
}) {
  const { t } = useWorkflowI18n();
  const phase = rowPhase(r);
  const children = depth < MAX_DEPTH ? (childrenOf?.(r.runId) ?? []) : [];
  // With its sub-agents listed below, the note need not name them by id.
  const note = children.length && r.awaited === "children" && phase === "waiting" ? t.runs.waiting.subAgents : waitingNote(r, t);
  return (
    <li className={`lb-wf-runs__row lb-wf-runs__row--${phase}`} data-testid={`run-${r.runId}`}>
      <button
        type="button"
        className="lb-wf-runs__head"
        aria-expanded={open === r.runId}
        onClick={() => setOpen((o) => (o === r.runId ? null : r.runId))}
      >
        <span className="lb-wf-runs__phase">{t.runs.phases[phase] ?? phase}</span>
        <span className="lb-wf-runs__agent">{r.agent}</span>
        {where && <span className="lb-wf-runs__where">{where}</span>}
      </button>
      {phase === "held" && (
        <div className="lb-wf-runs__note">
          {t.runs.held(r.awaitedOn || undefined)}
          {r.holdExpiresAt ? ` · ${t.runs.rejectedIfUnruled(r.holdExpiresAt)}` : ""}
        </div>
      )}
      {phase === "held" && reviewRun && <ReviewBar row={r} onVerdict={reviewRun} readHeld={readHeldAnswer} />}
      {note && <div className="lb-wf-runs__note">{note}</div>}
      {depth === 0 && holdRun && <HoldBar row={r} onHold={holdRun} onChat={chatRun} />}
      {open === r.runId && <RunDetailView runId={r.runId} readRun={readRun} readRunPrompt={readRunPrompt} />}
      {children.length > 0 && (
        <ul className="lb-wf-runs__list lb-wf-runs__children" aria-label={t.runs.subAgentsOf(r.agent)}>
          {children.map((c) => (
            <RunRow key={c.runId} row={c} open={open} setOpen={setOpen} readRun={readRun} readRunPrompt={readRunPrompt} childrenOf={childrenOf} reviewRun={reviewRun} readHeldAnswer={readHeldAnswer} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

function RunDetailView({
  runId,
  readRun,
  readRunPrompt,
}: {
  runId: string;
  readRun?: (runId: string) => Promise<RunDetail>;
  readRunPrompt?: (runId: string) => Promise<RunPrompt>;
}) {
  const { t } = useWorkflowI18n();
  const [tab, setTab] = useState<"result" | "prompt">("result");
  const [detail, setDetail] = useState<RunDetail>();
  const [prompt, setPrompt] = useState<RunPrompt>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    readRun?.(runId)
      .then((d) => !cancelled && setDetail(d))
      .catch((e) => !cancelled && setError(String(e instanceof Error ? e.message : e)));
    return () => {
      cancelled = true;
    };
  }, [runId, readRun]);

  // The prompt only when asked for: it can be large, and most rows are
  // opened for their answer.
  useEffect(() => {
    if (tab !== "prompt" || prompt || !readRunPrompt) return;
    let cancelled = false;
    readRunPrompt(runId)
      .then((p) => !cancelled && setPrompt(p))
      .catch((e) => !cancelled && setError(String(e instanceof Error ? e.message : e)));
    return () => {
      cancelled = true;
    };
  }, [tab, runId, prompt, readRunPrompt]);

  return (
    <div className="lb-wf-runs__detail">
      <div className="lb-wf-runs__tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "result"} onClick={() => setTab("result")}>
          {t.runs.result}
        </button>
        {readRunPrompt && (
          <button type="button" role="tab" aria-selected={tab === "prompt"} onClick={() => setTab("prompt")}>
            {t.runs.prompt}
          </button>
        )}
      </div>
      {error && <div className="lb-wf-finding lb-wf-finding--error">{error}</div>}
      {tab === "result" &&
        (detail ? (
          <>
            <div className="lb-wf-runs__meta">
              {detail.status}
              {detail.model ? ` · ${detail.model}` : ""}
              {detail.outputTokens !== undefined ? ` · ${t.runs.tokens(detail.inputTokens ?? 0, detail.outputTokens)}` : ""}
            </div>
            {detail.error && <div className="lb-wf-finding lb-wf-finding--error">{detail.error}</div>}
            {detail.structured && <pre className="lb-wf-json">{JSON.stringify(detail.structured, null, 2)}</pre>}
            <pre className="lb-wf-runs__text">{detail.finalText || (detail.status === "running" ? `(${t.runs.stillRunning})` : `(${t.runs.noAnswer})`)}</pre>
          </>
        ) : (
          !error && <p className="lb-wf-team__hint">{t.runs.loading}</p>
        ))}
      {tab === "prompt" &&
        (prompt ? (
          <>
            <div className="lb-wf-runs__meta">{t.runs.systemAsSent}</div>
            <pre className="lb-wf-runs__text">{prompt.system || `(${t.runs.none2})`}</pre>
            <div className="lb-wf-runs__meta">{t.runs.input}</div>
            <pre className="lb-wf-runs__text">{prompt.input || `(${t.runs.none2})`}</pre>
          </>
        ) : (
          !error && <p className="lb-wf-team__hint">{t.runs.loading}</p>
        ))}
    </div>
  );
}
