// The app's language: the message pack for the chosen locale, from context.
// Same pattern as the chat's (src/chat/i18n): typed packs, functions for text
// that takes values, `plural` for counts. Pure libs take the pack as an
// argument defaulting to English, so their callers outside React keep working.
import { createContext, createElement, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { en, type AppMessages } from "./en";
import { ru } from "./ru";
import { uk } from "./uk";
import { LoomcycleLocale } from "./LoomcycleLocale";
import { resolveInitialLocale, saveLocale, type AppLocale } from "../state/locale";
import { en as chatEn, resolveMessages as resolveChatMessages, type ChatMessages } from "../chat/i18n";

export { en, type AppMessages };

const packs: Record<AppLocale, AppMessages> = { en, ru, uk };

/** Each language named in itself, for the picker. */
export const LOCALE_NAMES: Record<AppLocale, string> = { en: "English", ru: "Русский", uk: "Українська" };

export interface AppI18n {
  locale: AppLocale;
  t: AppMessages;
  /** The chat's pack in the same language, for the chat's helpers the app
   *  calls (describeError). */
  chatT: ChatMessages;
  setLocale(locale: AppLocale): void;
}

const AppI18nContext = createContext<AppI18n>({ locale: "en", t: en, chatT: chatEn, setLocale: () => {} });

export function useAppI18n(): AppI18n {
  return useContext(AppI18nContext);
}

/** The language as a ref, for effects and callbacks that write a message:
 *  they read the current one without depending on it (and re-running). */
export function useI18nRef(): { readonly current: AppI18n } {
  const i18n = useAppI18n();
  const ref = useRef(i18n);
  ref.current = i18n;
  return ref;
}

/** Holds the app's language: starts from the saved choice or the browser's,
 *  keeps <html lang> in step, and saves an explicit pick. */
export function AppLocaleProvider({ children, initial }: { children?: ReactNode; initial?: AppLocale }) {
  const [locale, setLocaleState] = useState<AppLocale>(() => initial ?? resolveInitialLocale());

  useLayoutEffect(() => {
    if (typeof document !== "undefined") document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((next: AppLocale) => {
    saveLocale(next);
    setLocaleState(next);
  }, []);

  const value = useMemo<AppI18n>(
    () => ({ locale, t: packs[locale], chatT: resolveChatMessages(locale), setLocale }),
    [locale, setLocale],
  );
  // The embedded loomcycle components (Library, Documents, Memory, Boards, the
  // def-fields editors) follow the same choice.
  return createElement(AppI18nContext.Provider, { value }, createElement(LoomcycleLocale, { locale }, children));
}
