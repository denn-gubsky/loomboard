// The canvas's language. A host passes a BCP 47 `locale` to <WorkflowCanvas>;
// the pack for its primary language is used (English when the package ships
// none), and `messages` lays single strings over it, section by section.
// Components read the pack from context; pure libs take it as an argument
// defaulting to English. Validation findings are not here: they mirror the
// runtime's own English messages, and the canvas merges the two by text.
import { createContext, createElement, useContext, useMemo, type ReactNode } from "react";
import { LoomcycleI18nProvider } from "@loomcycle/i18n";
import codeEditorRu from "@loomcycle/code-editor/locales/ru";
import codeEditorUk from "@loomcycle/code-editor/locales/uk";
import defFieldsRu from "@loomcycle/def-fields/locales/ru";
import defFieldsUk from "@loomcycle/def-fields/locales/uk";
import { en, type WorkflowMessages } from "./en";
import { ru } from "./ru";
import { uk } from "./uk";

export { en, ru, uk, type WorkflowMessages };

/** Any section of a pack may be given in part; what is left out stays the pack's. */
export type WorkflowMessagesOverride = {
  [K in keyof WorkflowMessages]?: Partial<WorkflowMessages[K]>;
};

export interface WorkflowI18n {
  locale: string;
  t: WorkflowMessages;
}

const packs: Record<string, WorkflowMessages> = { en, ru, uk };

// The field lists, hook editors and JSON editor the canvas embeds are other
// packages with their own text; these are their translations. One stable
// array: a new one would rebuild their catalog index.
const EMBEDDED_CATALOGS = [defFieldsRu, defFieldsUk, codeEditorRu, codeEditorUk];

export function resolveWorkflowMessages(locale: string | undefined, override?: WorkflowMessagesOverride): WorkflowMessages {
  const base = (locale && packs[locale.split(/[-_]/)[0].toLowerCase()]) || en;
  if (!override) return base;
  const out = { ...base } as Record<string, unknown>;
  for (const section of Object.keys(override) as (keyof WorkflowMessages)[]) {
    const o = override[section];
    if (o) out[section] = { ...base[section], ...o };
  }
  return out as WorkflowMessages;
}

const WorkflowI18nContext = createContext<WorkflowI18n>({ locale: "en", t: en });

export function useWorkflowI18n(): WorkflowI18n {
  return useContext(WorkflowI18nContext);
}

export function WorkflowLocaleProvider({
  locale,
  messages,
  children,
}: {
  locale?: string;
  messages?: WorkflowMessagesOverride;
  children?: ReactNode;
}) {
  const value = useMemo<WorkflowI18n>(
    () => ({ locale: locale ?? "en", t: resolveWorkflowMessages(locale, messages) }),
    [locale, messages],
  );
  // With no `locale` the embedded components keep a host's own provider.
  const embedded = createElement(LoomcycleI18nProvider, { locale: locale?.replace(/_/g, "-"), catalogs: EMBEDDED_CATALOGS }, children);
  return createElement(WorkflowI18nContext.Provider, { value }, embedded);
}
