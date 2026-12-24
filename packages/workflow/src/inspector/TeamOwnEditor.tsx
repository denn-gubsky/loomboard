import { useEffect, useState } from "react";
import { FoldedFieldList, agentDefRegistry, type DefValue } from "@loomcycle/def-fields";
import { DECISION_TOOL, decisionBlockFaults, hasDecisionTool } from "../lib/decision";
import type { DecisionModelInfo } from "../types";
import type { JsonObject } from "../lib/model";
import { LOCAL_KINDS, type LocalKind, type TeamOwnEntry } from "../lib/teamLocal";
import { WEBHOOK_SECRET_FIELD } from "../lib/localEdit";
import { useWorkflowI18n } from "../i18n";
import { rich } from "../i18n/rich";

// The team's own definitions (RFC DV), editable: what the team declares for
// itself under `local`. One section per kind, each with an Add row; each entry
// can be opened to edit, or removed.
//
// An agent is edited with the same field list the Library uses for an agent
// definition (def-fields' agentDefRegistry), as the loomcycle Web UI does. The
// other kinds have only a handful of fields, so each gets a small form rather
// than raw JSON.
//
// A webhook's auth names ENVIRONMENT VARIABLES, never their values: the form
// asks for a variable's name and nothing else.

// Each kind's title, hint and rename note come from the pack (ownEditor).

export interface TeamOwnEditorProps {
  entries: TeamOwnEntry[];
  bodies: Record<LocalKind, Record<string, JsonObject>>;
  disabled?: boolean;
  onAdd: (kind: LocalKind, name: string) => string | undefined;
  onSet: (kind: LocalKind, name: string, body: JsonObject) => void;
  onRemove: (kind: LocalKind, name: string) => void;
  /** Rename an entry and every ./name reference to it; returns why not. */
  onRename?: (kind: LocalKind, from: string, to: string) => string | undefined;
  /** An entry to open, as "kind/name" (e.g. from a node's Edit link). A new
   *  object each time it is asked for, so asking again reopens it. */
  focus?: { key: string };
  /** The runtime's decision models, for an own agent's Decision tool.
   *  Absent: not loaded, or the host cannot list them. */
  decisionModels?: DecisionModelInfo[];
}

export function TeamOwnEditor({ entries, bodies, disabled, onAdd, onSet, onRemove, onRename, focus, decisionModels }: TeamOwnEditorProps) {
  const { t } = useWorkflowI18n();
  const [open, setOpen] = useState<string | undefined>(focus?.key);
  useEffect(() => {
    if (focus) setOpen(focus.key);
  }, [focus]);
  const ownChannels = Object.keys(bodies.channels).sort().map((n) => `./${n}`);
  return (
    <section className="lb-wf-team lb-wf-team-own" aria-label={t.inspector.ownLabel}>
      <h3 className="lb-wf-team__title">{t.inspector.own}</h3>
      <p className="lb-wf-team__hint">{rich(t.ownEditor.hint, { ref: <code>./name</code> })}</p>
      {LOCAL_KINDS.map((kind) => (
        <div key={kind} className="lb-wf-team-own__kind" data-testid={`own-kind-${kind}`}>
          <h4 title={t.ownEditor.hints[kind]}>{t.inspector.ownKinds[kind]}</h4>
          <ul>
            {entries
              .filter((e) => e.kind === kind)
              .map((e) => {
                const key = `${kind}/${e.name}`;
                return (
                  <li key={key} data-testid={`own-${kind}-${e.name}`}>
                    <div className="lb-wf-team-own__row">
                      <code>{e.ref}</code>
                      <span className="lb-wf-toolbar__spacer" />
                      <button
                        type="button"
                        className="lb-wf-btn"
                        aria-expanded={open === key}
                        aria-label={t.ownEditor.editLabel(e.ref)}
                        onClick={() => setOpen(open === key ? undefined : key)}
                      >
                        {open === key ? t.ownEditor.done : t.ownEditor.edit}
                      </button>
                      <button
                        type="button"
                        className="lb-wf-btn"
                        aria-label={t.ownEditor.removeLabel(e.ref)}
                        disabled={disabled}
                        onClick={() => onRemove(kind, e.name)}
                      >
                        {t.ownEditor.remove}
                      </button>
                    </div>
                    {e.facts.length > 0 && <div className="lb-wf-team-own__facts">{e.facts.join(" · ")}</div>}
                    {e.note && <div className="lb-wf-team__hint">{e.note}</div>}
                    {open === key && onRename && (
                      <RenameRow
                        current={e.name}
                        kind={kind}
                        disabled={disabled}
                        onRename={(to) => {
                          const why = onRename(kind, e.name, to);
                          if (!why) setOpen(`${kind}/${to}`);
                          return why;
                        }}
                      />
                    )}
                    {open === key && (
                      <BodyEditor
                        kind={kind}
                        body={bodies[kind][e.name] ?? {}}
                        channels={ownChannels}
                        decisionModels={decisionModels}
                        disabled={disabled}
                        onChange={(b) => onSet(kind, e.name, b)}
                      />
                    )}
                  </li>
                );
              })}
          </ul>
          <AddRow kind={kind} disabled={disabled} onAdd={(name) => {
            const why = onAdd(kind, name);
            if (!why) setOpen(`${kind}/${name}`);
            return why;
          }} />
        </div>
      ))}
    </section>
  );
}


function RenameRow({
  current,
  kind,
  disabled,
  onRename,
}: {
  current: string;
  kind: LocalKind;
  disabled?: boolean;
  onRename: (to: string) => string | undefined;
}) {
  const { t } = useWorkflowI18n();
  const [to, setTo] = useState(current);
  const [error, setError] = useState<string>();
  return (
    <form
      className="lb-wf-team-own__add"
      onSubmit={(e) => {
        e.preventDefault();
        setError(onRename(to.trim()));
      }}
    >
      <input className="lb-wf-input" aria-label={t.ownEditor.renameTo} value={to} disabled={disabled} onChange={(e) => setTo(e.target.value)} />
      <button type="submit" className="lb-wf-btn" disabled={disabled || !to.trim() || to.trim() === current}>
        {t.ownEditor.rename}
      </button>
      {t.ownEditor.renameNotes[kind] && <div className="lb-wf-team__hint">{t.ownEditor.renameNotes[kind]}</div>}
      {error && <div className="lb-wf-finding lb-wf-finding--error">{error}</div>}
    </form>
  );
}

function AddRow({ kind, disabled, onAdd }: { kind: LocalKind; disabled?: boolean; onAdd: (name: string) => string | undefined }) {
  const { t } = useWorkflowI18n();
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  return (
    <form
      className="lb-wf-team-own__add"
      onSubmit={(e) => {
        e.preventDefault();
        const why = onAdd(name.trim());
        setError(why);
        if (!why) setName("");
      }}
    >
      <input
        className="lb-wf-input"
        aria-label={t.ownEditor.newName[kind]}
        placeholder={t.ownEditor.name}
        value={name}
        disabled={disabled}
        onChange={(e) => setName(e.target.value)}
      />
      <button type="submit" className="lb-wf-btn" disabled={disabled || !name.trim()}>
        {t.ownEditor.add}
      </button>
      {error && <div className="lb-wf-finding lb-wf-finding--error">{error}</div>}
    </form>
  );
}

/** Decision models for one of the team's own agents: which ones this runtime
 *  has, whether the agent can ask them, and what is wrong with its `decision`
 *  block. The block itself is edited in the fields above ("Decision models",
 *  an advanced field under Tools & access, def-fields 0.4.0); the registry's
 *  inputs are free text, so the names are given here. Shown only where it has something to say. */
function AgentDecisionNote({
  body,
  models,
  disabled,
  onChange,
}: {
  body: JsonObject;
  models?: DecisionModelInfo[];
  disabled?: boolean;
  onChange: (b: JsonObject) => void;
}) {
  const { t } = useWorkflowI18n();
  const can = hasDecisionTool(body);
  const faults = decisionBlockFaults(body, models?.map((m) => m.name), t);
  if (!models?.length && !can && body.decision === undefined) return null;
  const tools = Array.isArray(body.tools) ? body.tools : [];
  return (
    <div className="lb-wf-team-own__decision" data-testid="own-agent-decision">
      <span className="lb-wf-field__label">{t.ownEditor.decisionModels}</span>
      {models?.length ? (
        <p className="lb-wf-team__hint">
          {t.ownEditor.onThisRuntime}{" "}
          {models.map((m, i) => (
            <span key={m.name}>
              {i > 0 && ", "}
              <code>{m.name}</code>
              {m.default ? ` (${t.ownEditor.default})` : ""}
            </span>
          ))}
          . {can ? t.ownEditor.asksThem : t.ownEditor.cannotAskThem}
        </p>
      ) : (
        <p className="lb-wf-team__hint">
          {can ? t.ownEditor.asksModels : t.ownEditor.cannotAskModels}
        </p>
      )}
      {can && (
        <p className="lb-wf-team__hint">
          {rich(t.ownEditor.narrow, { field: <em>{t.ownEditor.decisionModels}</em> })}
        </p>
      )}
      {!can && (
        <button type="button" className="lb-wf-btn" disabled={disabled} onClick={() => onChange({ ...body, tools: [...tools, DECISION_TOOL] })}>
          {t.ownEditor.addDecision}
        </button>
      )}
      {faults.map((f) => (
        <div key={f} className="lb-wf-finding lb-wf-finding--error">
          {f}
        </div>
      ))}
    </div>
  );
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function obj(v: unknown): JsonObject {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as JsonObject) : {};
}

/** A body with `key` set, or removed when the value is empty. */
function withField(body: JsonObject, key: string, value: JsonObject[string] | undefined): JsonObject {
  const { [key]: _old, ...rest } = body;
  if (value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) return rest;
  return { ...rest, [key]: value };
}

function list(v: string): string[] {
  return v
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function BodyEditor({
  kind,
  body,
  channels,
  disabled,
  onChange,
  decisionModels,
}: {
  kind: LocalKind;
  body: JsonObject;
  channels: string[];
  disabled?: boolean;
  onChange: (b: JsonObject) => void;
  decisionModels?: DecisionModelInfo[];
}) {
  const { t } = useWorkflowI18n();
  const field = (label: string, control: React.ReactNode) => (
    <label className="lb-wf-field lb-wf-team-own__field">
      <span className="lb-wf-field__label">{label}</span>
      {control}
    </label>
  );
  const text = (key: string, label: string, placeholder = "") =>
    field(
      label,
      <input
        aria-label={label}
        value={str(body[key])}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => onChange(withField(body, key, e.target.value))}
      />,
    );
  const channelSelect = () =>
    field(
      t.ownEditor.publishesTo,
      <select
        aria-label={t.ownEditor.publishesTo}
        value={str(body.channel)}
        disabled={disabled}
        onChange={(e) => onChange(withField(body, "channel", e.target.value))}
      >
        <option value="">— {t.ownEditor.oneOfOwnChannels} —</option>
        {channels.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>,
    );

  if (kind === "agents") {
    return (
      <div className="lb-wf-team-own__editor">
        <FoldedFieldList
          registry={agentDefRegistry}
          value={body as DefValue}
          onChange={(next) => onChange(next as JsonObject)}
          disabled={disabled}
          hideToolbar
        />
        <AgentDecisionNote body={body} models={decisionModels} disabled={disabled} onChange={onChange} />
      </div>
    );
  }

  if (kind === "skills") {
    const tools = Array.isArray(body.tools) ? body.tools.filter((t): t is string => typeof t === "string") : [];
    return (
      <div className="lb-wf-team-own__editor">
        {text("description", t.ownEditor.description)}
        {field(
          t.ownEditor.toolsItNeeds,
          <input
            aria-label={t.ownEditor.toolsItNeeds}
            value={tools.join(", ")}
            placeholder={t.ownEditor.toolsPlaceholder}
            disabled={disabled}
            onChange={(e) => onChange(withField(body, "tools", list(e.target.value)))}
          />,
        )}
        {field(
          t.ownEditor.body,
          <textarea
            aria-label={t.ownEditor.body}
            rows={6}
            value={str(body.body)}
            disabled={disabled}
            onChange={(e) => onChange({ ...body, body: e.target.value })}
          />,
        )}
      </div>
    );
  }

  if (kind === "channels") {
    const num = (key: string, label: string) =>
      field(
        label,
        <input
          aria-label={label}
          type="number"
          min={0}
          value={typeof body[key] === "number" ? String(body[key]) : ""}
          disabled={disabled}
          onChange={(e) => onChange(withField(body, key, e.target.value === "" ? undefined : Number(e.target.value)))}
        />,
      );
    return (
      <div className="lb-wf-team-own__editor">
        {field(
          t.ownEditor.scope,
          <select aria-label={t.ownEditor.scope} value={str(body.scope)} disabled={disabled} onChange={(e) => onChange({ ...body, scope: e.target.value })}>
            <option value="tenant">tenant — {t.ownEditor.scopeTenant}</option>
            <option value="user">user — {t.ownEditor.scopeUser}</option>
          </select>,
        )}
        {field(
          t.ownEditor.semantic,
          <select
            aria-label={t.ownEditor.semantic}
            value={str(body.semantic)}
            disabled={disabled}
            onChange={(e) => onChange(withField(body, "semantic", e.target.value))}
          >
            <option value="">queue ({t.ownEditor.default})</option>
            <option value="queue">queue</option>
            <option value="topic">topic</option>
          </select>,
        )}
        {num("default_ttl", t.ownEditor.ttl)}
        {num("max_messages", t.ownEditor.maxMessages)}
        <label className="lb-wf-form-editor__check">
          <input
            type="checkbox"
            checked={body.hold === true}
            disabled={disabled}
            onChange={(e) => onChange(withField(body, "hold", e.target.checked ? true : undefined))}
          />
          hold — {t.ownEditor.hold}
        </label>
        {text("description", t.ownEditor.description)}
      </div>
    );
  }

  if (kind === "schedules") {
    return (
      <div className="lb-wf-team-own__editor">
        {text("schedule", t.ownEditor.cadence, t.ownEditor.cadencePlaceholder)}
        {channelSelect()}
        <PayloadField value={body.payload} disabled={disabled} onChange={(p) => onChange(withField(body, "payload", p))} />
      </div>
    );
  }

  // webhooks
  const auth = obj(body.auth);
  const authKind = str(auth.kind) || "hmac";
  const secretField = WEBHOOK_SECRET_FIELD[authKind];
  const setAuth = (next: JsonObject) => onChange({ ...body, auth: next });
  return (
    <div className="lb-wf-team-own__editor">
      {field(
        t.ownEditor.auth,
        <select
          aria-label={t.ownEditor.auth}
          value={authKind}
          disabled={disabled}
          onChange={(e) => {
            // The secret's name moves to the field the new kind reads.
            const old = secretField ? str(auth[secretField]) : "";
            const nextField = WEBHOOK_SECRET_FIELD[e.target.value];
            const { signing_secret_env: _s, bearer_token_env: _b, ...rest } = auth;
            setAuth({ ...rest, kind: e.target.value, ...(nextField ? { [nextField]: old } : {}) });
          }}
        >
          <option value="hmac">hmac — {t.ownEditor.authHmac}</option>
          <option value="bearer">bearer — {t.ownEditor.authBearer}</option>
          <option value="none">none — {t.ownEditor.authNone}</option>
        </select>,
      )}
      {secretField &&
        field(
          authKind === "hmac" ? t.ownEditor.secretEnv : t.ownEditor.tokenEnv,
          <input
            aria-label={authKind === "hmac" ? t.ownEditor.secretEnv : t.ownEditor.tokenEnv}
            value={str(auth[secretField])}
            placeholder={t.ownEditor.envPlaceholder}
            disabled={disabled}
            onChange={(e) => setAuth({ ...auth, [secretField]: e.target.value.trim() })}
          />,
        )}
      {channelSelect()}
      {field(
        t.ownEditor.attribute,
        <input
          aria-label={t.ownEditor.attributeLabel}
          value={str(obj(body.payload_mapping).user_id)}
          placeholder={t.ownEditor.attributePlaceholder}
          disabled={disabled}
          onChange={(e) =>
            onChange(withField(body, "payload_mapping", e.target.value.trim() ? { user_id: e.target.value.trim() } : undefined))
          }
        />,
      )}
    </div>
  );
}

/** A schedule's payload: any JSON, kept as text until it parses. */
function PayloadField({
  value,
  disabled,
  onChange,
}: {
  value: JsonObject[string] | undefined;
  disabled?: boolean;
  onChange: (v: JsonObject[string] | undefined) => void;
}) {
  const { t } = useWorkflowI18n();
  const [draft, setDraft] = useState(value === undefined ? "" : JSON.stringify(value, null, 2));
  const [bad, setBad] = useState(false);
  return (
    <label className="lb-wf-field lb-wf-team-own__field">
      <span className="lb-wf-field__label">{t.ownEditor.payload}</span>
      <textarea
        aria-label={t.ownEditor.payloadLabel}
        rows={4}
        value={draft}
        disabled={disabled}
        onChange={(e) => {
          setDraft(e.target.value);
          if (!e.target.value.trim()) {
            setBad(false);
            onChange(undefined);
            return;
          }
          try {
            onChange(JSON.parse(e.target.value));
            setBad(false);
          } catch {
            setBad(true);
          }
        }}
      />
      {bad && <span className="lb-wf-finding lb-wf-finding--error">{t.ownEditor.payloadInvalid}</span>}
    </label>
  );
}
