import "../index.css";
import "./panel.css";
import { en } from "../i18n/en";
import { ru } from "../i18n/ru";
import { uk } from "../i18n/uk";
import { resolveInitialLocale } from "../state/locale";

// The one-time microphone page (RFC GI D3): the side panel opens it in a tab
// because Chrome shows no permission prompt in a side panel. The grant
// belongs to the extension's origin, so the panel can record once it is
// given here. The stream is closed at once: this page records nothing.

const allow = document.getElementById("allow") as HTMLButtonElement;
const status = document.getElementById("status") as HTMLParagraphElement;

// The page shares the panel's origin, so it reads the language the panel saved.
const locale = resolveInitialLocale();
const m = { en, ru, uk }[locale].ext.mic;
document.documentElement.lang = locale;
document.title = m.title;
(document.getElementById("heading") as HTMLElement).textContent = m.heading;
(document.getElementById("intro") as HTMLElement).textContent = m.intro;
allow.textContent = m.allow;

async function closeThisTab() {
  const tab = await chrome.tabs.getCurrent();
  if (tab?.id !== undefined) await chrome.tabs.remove(tab.id);
}

allow.addEventListener("click", async () => {
  allow.disabled = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    status.textContent = m.allowed;
    setTimeout(() => void closeThisTab(), 1500);
  } catch (e) {
    const name = e instanceof DOMException ? e.name : "";
    status.textContent =
      name === "NotAllowedError"
        ? m.blocked
        : name === "NotFoundError"
          ? m.notFound
          : m.failed;
    allow.disabled = false;
  }
});
