// The app's language, persisted in localStorage and reflected as lang on
// <html>. Resolution is pure so it is unit-tested in the node env; the
// localStorage/navigator wrappers are thin and env-guarded (as in theme.ts).

export const APP_LOCALES = ["en", "ru", "uk"] as const;
export type AppLocale = (typeof APP_LOCALES)[number];

const KEY = "loomboard.locale";

/** A shipped locale for a tag ("uk-UA" → "uk"), or null. Pure. */
export function parseLocale(raw: string | null | undefined): AppLocale | null {
  const primary = raw?.split(/[-_]/)[0].toLowerCase();
  return (APP_LOCALES as readonly string[]).includes(primary ?? "") ? (primary as AppLocale) : null;
}

/** The language to show: a saved choice wins; else the first of the browser's
 *  languages the app ships; else English. Pure — the caller supplies both. */
export function pickLocale(saved: AppLocale | null, browser: readonly string[]): AppLocale {
  if (saved) return saved;
  for (const tag of browser) {
    const l = parseLocale(tag);
    if (l) return l;
  }
  return "en";
}

export function loadLocale(): AppLocale | null {
  try {
    return parseLocale(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export function saveLocale(locale: AppLocale): void {
  try {
    localStorage.setItem(KEY, locale);
  } catch {
    // Storage unavailable (e.g. private mode) — the choice just won't persist.
  }
}

export function browserLanguages(): readonly string[] {
  if (typeof navigator === "undefined") return [];
  return navigator.languages?.length ? navigator.languages : navigator.language ? [navigator.language] : [];
}

export function resolveInitialLocale(): AppLocale {
  return pickLocale(loadLocale(), browserLanguages());
}
