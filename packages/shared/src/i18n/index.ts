import { de, type MessageKey } from "./de.js";
import { en } from "./en.js";

export type { MessageKey } from "./de.js";
export type Locale = "de" | "en";
export const LOCALES: readonly Locale[] = ["de", "en"];

export const dictionaries: Record<Locale, Record<MessageKey, string>> = { de, en };

/** Übersetzt einen Schlüssel und ersetzt {platzhalter}. Texte stehen nur in den Sprachdateien, nie im Code. */
export function t(locale: Locale, key: MessageKey, vars: Record<string, string | number> = {}): string {
  const text = dictionaries[locale][key] ?? dictionaries.de[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? `{${name}}`));
}

export function normalizeLocale(value: unknown): Locale {
  return value === "en" ? "en" : "de";
}
