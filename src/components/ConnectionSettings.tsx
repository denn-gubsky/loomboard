import { useState } from "react";
import { useConnection } from "../state/connection";
import { isTauri } from "../lib/proxyMode";
import { CALLBACK_PATH } from "../lib/appSignIn";
import { blankBaseUrlMeans, hostedBaseUrl } from "../lib/buildConnection";
import SignInCard, { type Registration } from "./SignInCard";
import { useAppI18n } from "../i18n";
import { rich } from "../i18n/rich";

// The sign-in screen of the app (web SPA, desktop). Shown whenever we are not
// in the "connected" state.
export default function ConnectionSettings() {
  const { t } = useAppI18n();
  const s = t.signIn;
  const { settings, status, error, problem, connect, signInWithLoomcycle, retrySignIn, cancelSignIn } =
    useConnection();
  // A hosted loomboard offers its loomcycle's address, so a first visit starts
  // with it filled in; saved settings (even a blank Base URL) win.
  const hosted = hostedBaseUrl();
  const [baseUrl, setBaseUrl] = useState(settings?.baseUrl ?? hosted ?? "");

  // What the operator registers for this build. The desktop app's addresses
  // ship in loomcycle's `loomboard` preset; in `tauri dev` its webview is the
  // Vite dev server, an origin the preset does not list.
  const registration: Registration = isTauri
    ? { preset: true, origin: import.meta.env.DEV ? window.location.origin : undefined }
    : { redirectUri: `${window.location.origin}${CALLBACK_PATH}`, origin: window.location.origin };
  const blank = blankBaseUrlMeans(window.location.origin);

  return (
    <SignInCard
      intro={s.intro}
      baseUrl={baseUrl}
      onBaseUrlChange={setBaseUrl}
      baseUrlPlaceholder={hosted ?? s.baseUrlPlaceholder}
      baseUrlHint={
        <>
          {s.baseUrlHint}
          {blank && <> {rich(s.blankMeans, { url: <code>{blank}</code> })}</>}
        </>
      }
      blankBaseUrl={blank}
      busy={status === "connecting" || status === "signing-in"}
      waitingLabel={status === "signing-in" ? s.finishInBrowser : undefined}
      onCancel={isTauri ? cancelSignIn : undefined}
      onSignIn={() => void signInWithLoomcycle(baseUrl.trim())}
      onRetry={retrySignIn}
      onConnectToken={(token) => void connect({ baseUrl: baseUrl.trim(), token })}
      initialToken={settings?.token ?? ""}
      tokenHint={s.tokenHint}
      error={status === "error" ? error : null}
      problem={problem}
      registration={registration}
    />
  );
}
