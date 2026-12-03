// Plural forms for a count. English has two (one / other); Russian and
// Ukrainian have three (one / few / many: 1 файл, 2 файла, 5 файлов), which is
// why a message takes a count rather than a pre-built "N files".

export type PluralForms = { other: string } & Partial<Record<Intl.LDMLPluralRule, string>>;

const rulesCache = new Map<string, Intl.PluralRules>();

function rules(locale: string): Intl.PluralRules {
  let r = rulesCache.get(locale);
  if (!r) {
    r = new Intl.PluralRules(locale);
    rulesCache.set(locale, r);
  }
  return r;
}

/** The form of `forms` the locale uses for `n`, falling back to `other`. */
export function plural(locale: string, n: number, forms: PluralForms): string {
  return forms[rules(locale).select(n)] ?? forms.other;
}
