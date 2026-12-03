// The chat's language. A host passes a BCP 47 `locale`; the pack for its
// primary language is used (English when the chat has none), and `messages`
// overrides single strings over it — or supplies a whole language the chat
// does not ship. Components read the result from context; pure libs take it as
// an argument, defaulting to English so callers outside a <Chat> keep working.
import { createContext, createElement, useContext, useMemo, type ReactNode } from "react";
import { en, type ChatMessages } from "./en";
import { ru } from "./ru";
import { uk } from "./uk";

export { en, ru, uk, type ChatMessages };

/** Any depth of a message pack may be left out; what is left out stays English. */
export type ChatMessagesOverride = {
  [K in keyof ChatMessages]?: Partial<ChatMessages[K]>;
};

export interface ChatI18n {
  /** The BCP 47 tag numbers, plurals and dates are formatted in. */
  locale: string;
  t: ChatMessages;
}

const packs: Record<string, ChatMessages> = { en, ru, uk };

/** The language part of a tag: "uk-UA" → "uk". */
function primary(locale: string): string {
  return locale.split(/[-_]/)[0].toLowerCase();
}

/** The messages for `locale`, with the host's overrides over them. */
export function resolveMessages(locale: string | undefined, override?: ChatMessagesOverride): ChatMessages {
  const base = (locale && packs[primary(locale)]) || en;
  if (!override) return base;
  const out = { ...base } as Record<string, unknown>;
  for (const section of Object.keys(override) as (keyof ChatMessages)[]) {
    const o = override[section];
    if (o) out[section] = { ...base[section], ...o };
  }
  return out as ChatMessages;
}

export const englishI18n: ChatI18n = { locale: "en", t: en };

export const I18nContext = createContext<ChatI18n>(englishI18n);

/** The chat's language: `t` for the strings, `locale` for Intl formatting. */
export function useI18n(): ChatI18n {
  return useContext(I18nContext);
}

/** The language for chat components used outside a <Chat> — a SurfaceFrame
 *  in a host's own panel. <Chat> sets its own from its props. */
export function ChatLocaleProvider({
  locale,
  messages,
  children,
}: {
  locale?: string;
  messages?: ChatMessagesOverride;
  children?: ReactNode;
}) {
  const value = useMemo<ChatI18n>(
    () => ({ locale: locale ?? "en", t: resolveMessages(locale, messages) }),
    [locale, messages],
  );
  return createElement(I18nContext.Provider, { value }, children);
}
