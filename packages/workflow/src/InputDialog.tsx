import { useEffect, useState, type ReactNode } from "react";
import { chunkOptions, formInput, type ChunkOption, type FormResult, type InputField } from "./lib/inputForm";
import type { DocumentOption, WorkflowDataLayer } from "./types";
import { varValueError } from "./lib/teamLocal";
import { useWorkflowI18n } from "./i18n";

// The Start dialog of the Input node (RFC CZ "The Input node"): the team's
// form, filled in by the person starting it, then sent.
//
// A field with an `x-loomcycle-picker` is chosen, not typed: a document
// picker lists documents, a chunk picker lists the chunks of the document
// chosen in its sibling field. The value is still the plain id, which is all
// a headless caller would send. Without the host's listing (or when it
// fails) the field falls back to typing, so a picker never blocks a start.

import { MAX_LIMIT, runLimitFault, runLimits, type RunLimitRow } from "./lib/limits";
import type { RunLimits } from "./types";
export interface InputDialogProps {
  fields: InputField[];
  /** The team's declared variables, name → default (RFC DV). Each is offered
   *  prefilled; only the changed ones are sent. */
  vars?: Record<string, string>;
  listDocuments?: WorkflowDataLayer["listDocuments"];
  listChunks?: WorkflowDataLayer["listChunks"];
  busy?: boolean;
  /** Why Start cannot be pressed (unsaved changes, a live walk…). */
  blocked?: string;
  error?: string;
  /** The numbers this start may change (lib/limits.ts `runLimitRows`). Only
   *  the changed ones are sent. Absent: no limits are offered. */
  limits?: RunLimitRow[];
  onStart: (form: FormResult, vars?: Record<string, string>, limits?: RunLimits) => void;
  onClose: () => void;
}

type Values = Record<string, string | boolean | undefined>;

export function InputDialog({ fields, vars, limits, listDocuments, listChunks, busy, blocked, error, onStart, onClose }: InputDialogProps) {
  const { t } = useWorkflowI18n();
  const [values, setValues] = useState<Values>({});
  const [varValues, setVarValues] = useState<Record<string, string>>(() => ({ ...(vars ?? {}) }));
  const varNames = Object.keys(vars ?? {}).sort();
  const varErrors = Object.fromEntries(varNames.flatMap((n) => {
    const why = varValueError(varValues[n] ?? "", t);
    return why ? [[n, why]] : [];
  }));
  const [limitText, setLimitText] = useState<Record<string, string>>({});
  const limitFaulty = (limits ?? []).some((r) => runLimitFault(limitText[r.key] ?? ""));
  const limitName = (r: RunLimitRow) =>
    r.kind === "team" ? t.start.limitTeam : r.kind === "state" ? t.start.limitState(r.state) : t.start.limitTakes(r.from, r.on, r.to);
  const [plain, setPlain] = useState("");
  const [shown, setShown] = useState<Record<string, string>>({});
  // Choosing another document clears the chunks picked from the last one: a
  // chunk id from document A sent with document B would be a silent mismatch.
  const set = (name: string, v: string | boolean) =>
    setValues((cur) => {
      const next: Values = { ...cur, [name]: v };
      for (const f of fields) if (f.picker?.kind === "chunk" && f.picker.document === name) next[f.name] = undefined;
      return next;
    });

  const submit = () => {
    const form = formInput(fields, values, plain, t);
    setShown(form.errors);
    if (Object.keys(form.errors).length || Object.keys(varErrors).length || limitFaulty) return;
    // Only what differs from the default: the walk records exactly what the
    // person chose (spec.team.vars), and an untouched default stays the
    // definition's.
    const changed = Object.fromEntries(varNames.filter((n) => varValues[n] !== vars![n]).map((n) => [n, varValues[n]]));
    onStart(form, Object.keys(changed).length ? changed : undefined, limits ? runLimits(limits, limitText) : undefined);
  };

  return (
    <section className="lb-wf-start" role="dialog" aria-label={t.start.label}>
      <header className="lb-wf-start__head">
        <strong>{t.start.title}</strong>
        <span className="lb-wf-team__hint">
          {" "}— {t.start.hint}
        </span>
        <span className="lb-wf-toolbar__spacer" />
        <button type="button" className="lb-wf-btn" onClick={onClose}>
          {t.teamFile.close}
        </button>
      </header>

      {fields.length === 0 ? (
        <label className="lb-wf-start__field">
          {t.start.input}
          <textarea value={plain} rows={3} onChange={(e) => setPlain(e.target.value)} />
        </label>
      ) : (
        fields.map((f) => (
          <div key={f.name} className="lb-wf-start__field">
            <label htmlFor={`lb-wf-in-${f.name}`}>
              {f.title ?? f.name}
              {f.required && <span aria-hidden> *</span>}
              {f.variable && <code className="lb-wf-start__var">{`\${var.${f.variable}}`}</code>}
            </label>
            <FieldInput
              field={f}
              id={`lb-wf-in-${f.name}`}
              value={values[f.name]}
              documentId={f.picker?.document ? (values[f.picker.document] as string | undefined) : undefined}
              listDocuments={listDocuments}
              listChunks={listChunks}
              onChange={(v) => set(f.name, v)}
            />
            {shown[f.name] && <div className="lb-wf-finding lb-wf-finding--error">{shown[f.name]}</div>}
          </div>
        ))
      )}

      {varNames.length > 0 && (
        <fieldset className="lb-wf-start__vars">
          <legend>{t.start.variables}</legend>
          {varNames.map((n) => (
            <div key={n} className="lb-wf-start__field">
              <label htmlFor={`lb-wf-var-${n}`}>
                <code>{`\${var.${n}}`}</code>
                {varValues[n] !== vars![n] && <span className="lb-wf-team__hint"> · {t.start.changed}</span>}
              </label>
              <input
                id={`lb-wf-var-${n}`}
                value={varValues[n] ?? ""}
                placeholder={`(${t.start.empty})`}
                onChange={(e) => setVarValues((cur) => ({ ...cur, [n]: e.target.value }))}
              />
              {varErrors[n] && <div className="lb-wf-finding lb-wf-finding--error">{varErrors[n]}</div>}
            </div>
          ))}
        </fieldset>
      )}

      {limits && limits.length > 0 && (
        <details className="lb-wf-start__limits">
          <summary>{t.start.limits}</summary>
          <p className="lb-wf-team__hint">{t.start.limitsHint}</p>
          {limits.map((r) => {
            const text = limitText[r.key] ?? "";
            return (
              <div key={r.key} className="lb-wf-start__field">
                <label htmlFor={`lb-wf-limit-${r.key}`}>
                  {limitName(r)}
                  {text.trim() && Number(text) !== r.value && <span className="lb-wf-team__hint"> · {t.start.changed}</span>}
                </label>
                <input
                  id={`lb-wf-limit-${r.key}`}
                  type="number"
                  min={1}
                  max={MAX_LIMIT}
                  value={text}
                  placeholder={String(r.value)}
                  onChange={(e) => setLimitText((cur) => ({ ...cur, [r.key]: e.target.value }))}
                />
                {runLimitFault(text) && <div className="lb-wf-finding lb-wf-finding--error">{t.start.limitRange(MAX_LIMIT)}</div>}
              </div>
            );
          })}
        </details>
      )}

      {error && <div className="lb-wf-finding lb-wf-finding--error">{error}</div>}
      {blocked && <div className="lb-wf-finding lb-wf-finding--info">{blocked}</div>}
      <button type="button" className="lb-wf-btn lb-wf-btn--primary" onClick={submit} disabled={busy || !!blocked}>
        {busy ? t.start.starting : t.start.title}
      </button>
    </section>
  );
}

function FieldInput({
  field,
  id,
  value,
  documentId,
  listDocuments,
  listChunks,
  onChange,
}: {
  field: InputField;
  id: string;
  value: string | boolean | undefined;
  documentId?: string;
  listDocuments?: WorkflowDataLayer["listDocuments"];
  listChunks?: WorkflowDataLayer["listChunks"];
  onChange: (v: string | boolean) => void;
}) {
  if (field.type === "boolean") {
    return <input id={id} type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} />;
  }
  const typed = (
    <input
      id={id}
      type={field.type === "string" ? "text" : "number"}
      value={typeof value === "string" ? value : ""}
      onChange={(e) => onChange(e.target.value)}
    />
  );
  if (field.picker?.kind === "document" && listDocuments) {
    return <DocumentPicker id={id} field={field} value={value as string | undefined} list={listDocuments} onChange={onChange} fallback={typed} />;
  }
  if (field.picker?.kind === "chunk" && listChunks) {
    return (
      <ChunkPicker id={id} field={field} value={value as string | undefined} documentId={documentId} list={listChunks} onChange={onChange} fallback={typed} />
    );
  }
  return typed;
}

function DocumentPicker({
  id,
  field,
  value,
  list,
  onChange,
  fallback,
}: {
  id: string;
  field: InputField;
  value?: string;
  list: NonNullable<WorkflowDataLayer["listDocuments"]>;
  onChange: (v: string) => void;
  fallback: ReactNode;
}) {
  const { t } = useWorkflowI18n();
  const [docs, setDocs] = useState<DocumentOption[]>();
  const [failed, setFailed] = useState(false);
  const scope = field.picker?.scope ?? "user";
  const underPath = field.picker?.underPath;
  useEffect(() => {
    let cancelled = false;
    list({ scope, underPath })
      .then((d) => !cancelled && setDocs(d))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [list, scope, underPath]);
  if (failed) return <>{fallback}</>;
  return (
    <select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value)} disabled={!docs}>
      <option value="">{docs ? `— ${t.start.chooseDocument} —` : t.runs.loading}</option>
      {docs?.map((d) => (
        <option key={d.id} value={d.id}>
          {d.title}
        </option>
      ))}
    </select>
  );
}

function ChunkPicker({
  id,
  field,
  value,
  documentId,
  list,
  onChange,
  fallback,
}: {
  id: string;
  field: InputField;
  value?: string;
  documentId?: string;
  list: NonNullable<WorkflowDataLayer["listChunks"]>;
  onChange: (v: string) => void;
  fallback: ReactNode;
}) {
  const { t } = useWorkflowI18n();
  const [chunks, setChunks] = useState<ChunkOption[]>();
  const [failed, setFailed] = useState(false);
  const scope = field.picker?.scope ?? "user";
  const depth = field.picker?.depth;
  // A chunk picker that names no document field has nothing to list.
  const follows = !!field.picker?.document;
  useEffect(() => {
    setChunks(undefined);
    if (!documentId) return;
    let cancelled = false;
    list(documentId, { scope })
      .then((rows) => !cancelled && setChunks(chunkOptions(rows, depth)))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [list, documentId, scope, depth]);
  if (failed || !follows) return <>{fallback}</>;
  return (
    <select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value)} disabled={!chunks}>
      <option value="">{!documentId ? `— ${t.start.chooseDocumentFirst} —` : chunks ? `— ${t.start.chooseChunk} —` : t.runs.loading}</option>
      {chunks?.map((c) => (
        <option key={c.id} value={c.id}>
          {"  ".repeat(c.depth - 1)}
          {c.title}
        </option>
      ))}
    </select>
  );
}
