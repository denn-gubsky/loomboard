import { useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import type { AclCatalog, AuthzExplainResponse } from "@loomcycle/client";
import { useConnection, useLoomcycle } from "../state/connection";
import { describeError } from "../chat/lib/errors";
import { bindingLine, connectionFacts, decidingReasons, modeNote, outcomeNote, selfQuestion } from "../lib/myAccess";
import { useAppI18n } from "../i18n";

// What the connected principal is, and what its access rules let it do. For
// everyone: every question here is about the caller itself, which loomcycle
// answers for any principal. Managing other people's access stays in
// loomcycle's console.

export default function MyAccess() {
  const client = useLoomcycle();
  const { principal, signIn } = useConnection();
  const { t, chatT, locale } = useAppI18n();
  const m = t.myAccess;
  // The rule catalog (types and their verbs) is an operator read: a member
  // gets a refusal, and types the question without suggestions.
  const [catalog, setCatalog] = useState<AclCatalog | null>(null);
  const [action, setAction] = useState("");
  const [type, setType] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [answer, setAnswer] = useState<AuthzExplainResponse | null>(null);

  const hasRules = Boolean(principal?.acl_mode);
  useEffect(() => {
    if (!hasRules) return;
    const ac = new AbortController();
    client
      .getAclCatalog({ signal: ac.signal })
      .then(setCatalog)
      .catch(() => {});
    return () => ac.abort();
  }, [client, hasRules]);

  if (!principal) return null;
  const question = selfQuestion(action, type, name);
  const verbs = catalog?.types.find((t) => t.type === type.trim())?.verbs ?? [];

  async function ask(e: FormEvent) {
    e.preventDefault();
    if (!question || busy) return;
    setBusy(true);
    setError(undefined);
    setAnswer(null);
    try {
      setAnswer(await client.authzExplain(question));
    } catch (err) {
      setError(describeError(err, chatT));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="access-pane">
      <h2>{t.nav.access.label}</h2>

      <h3>{m.howConnected}</h3>
      <dl className="access-facts">
        {connectionFacts(principal, signIn !== null, t, locale).map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd>{f.value}</dd>
          </div>
        ))}
      </dl>

      <h3>{m.accessRules}</h3>
      <p className="access-note">{modeNote(principal.acl_mode, t)}</p>
      {hasRules && (
        <dl className="access-facts">
          <div>
            <dt>{m.mode}</dt>
            <dd>{principal.acl_mode}</dd>
          </div>
          {principal.acl_version !== undefined && (
            <div>
              <dt>{m.rulesVersion}</dt>
              <dd>v{principal.acl_version}</dd>
            </div>
          )}
          <div>
            <dt>{m.groups}</dt>
            <dd>{principal.groups?.length ? principal.groups.join(", ") : m.none}</dd>
          </div>
        </dl>
      )}

      {hasRules && (
        <>
          <h3>{m.mayI}</h3>
          <form className="access-ask" onSubmit={ask}>
            <span>{m.mayIPrefix}</span>
            <input
              aria-label={m.actionLabel}
              placeholder={m.actionPlaceholder}
              list="access-verbs"
              value={action}
              onChange={(e) => setAction(e.target.value)}
              spellCheck={false}
            />
            <input
              aria-label={m.typeLabel}
              placeholder={m.typePlaceholder}
              list="access-types"
              value={type}
              onChange={(e) => setType(e.target.value)}
              spellCheck={false}
            />
            <span>:</span>
            <input
              aria-label={m.nameLabel}
              placeholder={m.namePlaceholder}
              value={name}
              onChange={(e) => setName(e.target.value)}
              spellCheck={false}
            />
            <span>?</span>
            <button type="submit" className="btn-primary" disabled={!question || busy}>
              {busy ? <Loader2 size={14} className="spin" /> : m.ask}
            </button>
            <datalist id="access-types">
              {catalog?.types.map((t) => <option key={t.type} value={t.type} />)}
            </datalist>
            <datalist id="access-verbs">
              {verbs.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
          </form>
          {error && (
            <p className="access-error" role="alert">
              {error}
            </p>
          )}
          {answer && <Answer answer={answer} />}
        </>
      )}
    </section>
  );
}

function Answer({ answer }: { answer: AuthzExplainResponse }) {
  const { t } = useAppI18n();
  const m = t.myAccess;
  const effect = (e: string) => (Object.hasOwn(m.effects, e) ? m.effects[e as keyof typeof m.effects] : e);
  const d = answer.decision;
  const deciding = decidingReasons(d);
  const traces = answer.traces ?? [];
  const missing = answer.missing_acls ?? [];
  const applied = answer.applied_bindings ?? [];
  return (
    <div className="access-answer">
      <p className="access-answer__head">
        <span className={`access-pill access-pill--${d.outcome}`}>
          {effect(d.outcome)}
        </span>{" "}
        {outcomeNote(d, t)}
      </p>
      {deciding.length > 0 && (
        <p>{m.decidedBy(deciding.map((r) => t.myAccess.rule(r.acl, r.version, r.rule)).join("; "))}</p>
      )}
      {traces.length > 0 && (
        <table className="access-trace">
          <caption>{m.traceCaption}</caption>
          <thead>
            <tr>
              <th>{m.colList}</th>
              <th>{m.colRule}</th>
              <th>{m.colEffect}</th>
              <th>{m.colMatched}</th>
              <th>{m.colWhy}</th>
            </tr>
          </thead>
          <tbody>
            {traces.map((tr) => (
              <tr key={`${tr.acl}/${tr.rule}`}>
                <td>
                  {tr.acl}
                  {tr.version !== undefined && ` v${tr.version}`}
                </td>
                <td>{tr.rule}</td>
                <td>{effect(tr.effect)}</td>
                <td>{tr.matched ? m.yes : m.no}</td>
                <td>{tr.why}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p>{m.boundLists(applied.length ? applied.map(bindingLine).join("; ") : m.none)}</p>
      {missing.length > 0 && <p className="access-error">{m.missingLists(missing.join(", "))}</p>}
    </div>
  );
}
