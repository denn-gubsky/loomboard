import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Loader2, AlertCircle, Clock } from "lucide-react";
import { signInAddress, type SignInProblemKind } from "../lib/appSignIn";
import brandMark from "../assets/loomboard-favicon.svg";
import { useAppI18n } from "../i18n";
import { rich } from "../i18n/rich";

/** What the operator must register for this build, shown when loomcycle
 *  refuses loomboard as an app. */
export type Registration =
  | { redirectUri: string; origin: string }
  | { preset: true; origin?: string }
  /** An app registered as a ClientDef of its own (the Chrome extension). */
  | { clientDef: string; redirectUri: string; origin: string };

interface Props {
  intro: ReactNode;
  baseUrl: string;
  onBaseUrlChange: (v: string) => void;
  baseUrlPlaceholder: string;
  baseUrlHint: ReactNode;
  /** What a blank Base URL reaches on this platform (blankBaseUrlMeans);
   *  null when it reaches nothing. */
  blankBaseUrl: string | null;
  /** A sign-in or a token connect is under way. */
  busy: boolean;
  /** Shown while busy with a sign-in that waits on another window. */
  waitingLabel?: string;
  onCancel?: () => void;
  onSignIn: () => void;
  /** Resume a sign-in that is kept because loomcycle did not answer
   *  (problem "unreachable"). */
  onRetry?: () => void;
  /** The pasted-token path (RFC FL D7), kept under "Advanced". */
  onConnectToken: (token: string) => void;
  initialToken: string;
  tokenHint: ReactNode;
  error: string | null;
  problem: SignInProblemKind | null;
  registration: Registration;
  /** Always-visible notes under the sign-in button. */
  footer?: ReactNode;
}

// The sign-in screen shared by the app (web, desktop) and the extension's side
// panel. The default is "Sign in with loomcycle": the person enters only the
// Base URL and signs in on loomcycle's own page. Pasting a bearer stays
// available under Advanced, for token-only deployments and automation. Open,
// Advanced is the path: its button is the primary one and the sign-in button
// goes away, so the screen offers one action at a time.
export default function SignInCard(p: Props) {
  const { t } = useAppI18n();
  const s = t.signIn;
  const [token, setToken] = useState(p.initialToken);
  const [advanced, setAdvanced] = useState(p.initialToken !== "");
  // A server that offers no app sign-in leaves only the token path.
  useEffect(() => {
    if (p.problem === "unsupported") setAdvanced(true);
  }, [p.problem]);
  // Where the sign-in will send the person — the issuer must be on it, so this
  // is shown before anything leaves the app.
  const address = signInAddress(p.baseUrl, p.blankBaseUrl);
  const host = address ? hostOf(address) : null;

  function onSignIn(e: FormEvent) {
    e.preventDefault();
    if (p.busy) return;
    // Enter in the Base URL field still submits this form when its button is
    // hidden; with Advanced open it means the token path, the one on screen.
    if (advanced) p.onConnectToken(token.trim());
    else p.onSignIn();
  }
  function onToken(e: FormEvent) {
    e.preventDefault();
    if (!p.busy) p.onConnectToken(token.trim());
  }

  return (
    <div className="connect-screen">
      <div className="connect-card">
        <div className="connect-head">
          <img className="connect-logo" src={brandMark} alt="loomboard" />
          <h1>{s.title}</h1>
        </div>
        <p className="connect-sub">{p.intro}</p>

        <form className="connect-form" onSubmit={onSignIn}>
          <label className="field">
            <span>{s.baseUrl}</span>
            <input
              type="text"
              inputMode="url"
              placeholder={p.baseUrlPlaceholder}
              value={p.baseUrl}
              onChange={(e) => p.onBaseUrlChange(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
            <small>{p.baseUrlHint}</small>
          </label>

          {p.error && (
            <Problem
              kind={p.problem}
              message={p.error}
              registration={p.registration}
              onRetry={p.busy ? undefined : p.onRetry}
            />
          )}

          {p.busy && p.waitingLabel ? (
            <div className="connect-waiting">
              <Loader2 size={16} className="spin" /> {p.waitingLabel}
              {p.onCancel && (
                <button type="button" className="btn-ghost sm" onClick={p.onCancel}>
                  {t.common.cancel}
                </button>
              )}
            </div>
          ) : advanced ? null : (
            <button type="submit" className="btn-primary" disabled={p.busy}>
              {p.busy ? (
                <>
                  <Loader2 size={16} className="spin" /> {s.signingIn}
                </>
              ) : host ? (
                s.signInAt(host)
              ) : (
                s.signIn
              )}
            </button>
          )}
          {p.footer}
        </form>

        <details
          className="connect-advanced"
          open={advanced}
          onToggle={(e) => setAdvanced((e.currentTarget as HTMLDetailsElement).open)}
        >
          <summary>{s.advanced}</summary>
          <form className="connect-form" onSubmit={onToken}>
            <label className="field">
              <span>{s.token}</span>
              <input
                type="password"
                placeholder={s.tokenPlaceholder}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
              <small>
                {p.tokenHint} {s.tokenOnlyOperator}
              </small>
            </label>
            <button type="submit" className="btn-primary" disabled={p.busy}>
              {s.connectWithToken}
            </button>
          </form>
        </details>
      </div>
    </div>
  );
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).host || null;
  } catch {
    return null;
  }
}

function Problem({
  kind,
  message,
  registration,
  onRetry,
}: {
  kind: SignInProblemKind | null;
  message: string;
  registration: Registration;
  onRetry?: () => void;
}) {
  const { t } = useAppI18n();
  if (kind === "pending") {
    return (
      <div className="connect-note" role="status">
        <Clock size={16} />
        <span>{message}</span>
      </div>
    );
  }
  return (
    <div className="connect-error" role="alert">
      <AlertCircle size={16} />
      <div>
        <span>{message}</span>
        {kind === "unregistered" && <RegistrationHint r={registration} />}
        {kind === "unreachable" && onRetry && (
          <button type="button" className="btn-ghost sm" onClick={onRetry}>
            {t.common.tryAgain}
          </button>
        )}
      </div>
    </div>
  );
}

function RegistrationHint({ r }: { r: Registration }) {
  const { t } = useAppI18n();
  const s = t.signIn;
  const code = (v: ReactNode) => <code>{v}</code>;
  if ("preset" in r) {
    const parts = {
      preset: code("loomboard"),
      presets: code("LOOMCYCLE_PRESETS=…,loomboard"),
      origin: code(r.origin),
      key: code("auth.clients.loomboard.allowed_origins"),
    };
    return <p className="connect-register">{rich(r.origin ? s.registerPresetOrigin : s.registerPreset, parts)}</p>;
  }
  if ("clientDef" in r) {
    return (
      <p className="connect-register">
        {rich(s.registerClientDef, { app: code(r.clientDef), redirect: code(r.redirectUri), origin: code(r.origin) })}
      </p>
    );
  }
  return (
    <p className="connect-register">
      {rich(s.registerConfig, { key: code("auth.clients.loomboard"), redirect: code(r.redirectUri), origin: code(r.origin) })}
    </p>
  );
}
