import { useState } from "react";
import type { ConnectionSettings } from "../state/settings";
import { CLIENT_ID, type SignInProblemKind } from "../lib/appSignIn";
import { extRedirectUri } from "../lib/extSignIn";
import SignInCard from "../components/SignInCard";
import { useAppI18n } from "../i18n";
import { rich } from "../i18n/rich";

interface Props {
  onConnect: (s: ConnectionSettings) => void;
  onSignIn: (baseUrl: string) => void;
  /** Resume the stored sign-in after loomcycle did not answer. */
  onRetry: () => void;
  busy: boolean;
  error: string | null;
  problem: SignInProblemKind | null;
  initial: ConnectionSettings | null;
}

// A Chrome host match pattern for the loomcycle origin. Match patterns ignore the
// port (they match all ports on the host), so we use scheme + hostname + "/*".
function hostPattern(baseUrl: string): string | null {
  try {
    const u = new URL(baseUrl);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return `${u.protocol}//${u.hostname}/*`;
  } catch {
    return null;
  }
}

// Connection / sign-in screen for the side panel. Either path first requests
// host access for the loomcycle origin — in this click gesture, which Chrome
// requires, so the panel's fetch can reach loomcycle — then hands off to
// PanelApp: "Sign in with loomcycle" by default, a pasted bearer under Advanced.
export default function Connect({ onConnect, onSignIn, onRetry, busy, error, problem, initial }: Props) {
  const { t } = useAppI18n();
  const e = t.ext;
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl ?? "");
  const [localError, setLocalError] = useState<string | null>(null);
  // This install's addresses: the ID differs between a store install and an
  // unpacked one, so the operator registers them per install.
  const redirectUri = extRedirectUri(chrome.identity);
  const origin = window.location.origin;

  async function withHostAccess(then: (url: string) => void) {
    setLocalError(null);
    const url = baseUrl.trim();
    const pattern = hostPattern(url);
    if (!pattern) {
      setLocalError(e.invalidUrl);
      return;
    }
    try {
      const granted = await chrome.permissions.request({ origins: [pattern] });
      if (!granted) {
        setLocalError(e.hostPermissionRequired);
        return;
      }
    } catch {
      setLocalError(e.hostPermissionFailed);
      return;
    }
    then(url);
  }

  return (
    <SignInCard
      intro={e.intro}
      baseUrl={baseUrl}
      onBaseUrlChange={setBaseUrl}
      baseUrlPlaceholder="https://host:8788"
      baseUrlHint={e.baseUrlHint}
      blankBaseUrl={null}
      busy={busy}
      waitingLabel={busy ? e.finishInWindow : undefined}
      onSignIn={() => void withHostAccess(onSignIn)}
      onRetry={onRetry}
      onConnectToken={(token) => void withHostAccess((url) => onConnect({ baseUrl: url, token }))}
      initialToken={initial?.token ?? ""}
      tokenHint={e.tokenHint}
      error={localError ?? error}
      problem={localError ? null : problem}
      registration={{ clientDef: CLIENT_ID, redirectUri, origin }}
      footer={
        <small className="connect-register">
          {rich(e.operatorRegister, {
            app: <code>{CLIENT_ID}</code>,
            redirect: <code>{redirectUri}</code>,
            origin: <code>{origin}</code>,
          })}
        </small>
      }
    />
  );
}
