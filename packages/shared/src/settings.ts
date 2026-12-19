/**
 * Schema aller Einstellungen. Daraus entstehen /einstellungen (Optionen, Autocomplete, Panel)
 * und später die Dashboard-Formulare. Gespeichert wird in guild_settings (key → jsonb).
 */
export type SettingType = "boolean" | "integer" | "string" | "enum" | "channel" | "role";

export interface SettingOption {
  /** Kurzname, wie ihn der Benutzer im Befehl wählt. */
  name: string;
  /** Schlüssel in guild_settings. */
  key: string;
  type: SettingType;
  default: boolean | number | string | null;
  min?: number;
  max?: number;
  maxLength?: number;
  values?: readonly string[];
}

export const CATEGORIES = ["allgemein", "sprache", "musik", "tickets", "casino", "automod", "autorollen", "logs"] as const;
export type Category = (typeof CATEGORIES)[number];

export const SETTINGS: Record<Category, SettingOption[]> = {
  allgemein: [
    { name: "waehrung", key: "bank.currency_name", type: "string", default: "ZD-Coins", maxLength: 24 },
    { name: "startguthaben", key: "bank.start_balance", type: "integer", default: 50000, min: 0, max: 1_000_000_000 },
    { name: "verwaltungsrolle", key: "dashboard_role_id", type: "role", default: null }
  ],
  sprache: [{ name: "sprache", key: "language", type: "enum", default: "de", values: ["de", "en"] }],
  musik: [
    { name: "lautstaerke", key: "music.default_volume", type: "integer", default: 50, min: 1, max: 100 },
    { name: "now_playing_posten", key: "music.announce", type: "boolean", default: true },
    { name: "textkanal", key: "music.text_channel", type: "channel", default: null }
  ],
  tickets: [
    { name: "panel_kanal", key: "tickets.panel_channel", type: "channel", default: null },
    { name: "ticket_kategorie", key: "tickets.parent_category", type: "channel", default: null },
    { name: "transkript_kanal", key: "tickets.log_channel", type: "channel", default: null },
    { name: "max_offen", key: "tickets.max_open_per_user", type: "integer", default: 3, min: 1, max: 20 }
  ],
  casino: [
    { name: "blackjack", key: "casino.blackjack", type: "boolean", default: true },
    { name: "roulette", key: "casino.roulette", type: "boolean", default: true },
    { name: "max_einsatz", key: "casino.max_bet", type: "integer", default: 10000, min: 1, max: 1_000_000_000 },
    { name: "tageslimit_verlust", key: "casino.daily_loss_limit", type: "integer", default: 100000, min: 1, max: 1_000_000_000 },
    { name: "taeglich_belohnung", key: "bank.daily_reward", type: "integer", default: 2500, min: 0, max: 1_000_000_000 },
    { name: "spiel_cooldown", key: "casino.cooldown_seconds", type: "integer", default: 5, min: 0, max: 3600 },
    { name: "ueberweisung_cooldown", key: "bank.transfer_cooldown_seconds", type: "integer", default: 30, min: 0, max: 3600 }
  ],
  automod: [
    { name: "aktiv", key: "automod.enabled", type: "boolean", default: true },
    { name: "log_kanal", key: "automod.log_channel", type: "channel", default: null }
  ],
  autorollen: [{ name: "aktiv", key: "autoroles.enabled", type: "boolean", default: true }],
  logs: [
    { name: "log_kanal", key: "logs.channel", type: "channel", default: null },
    { name: "mitglieder", key: "logs.members", type: "boolean", default: true },
    { name: "nachrichten", key: "logs.messages", type: "boolean", default: true },
    { name: "moderation", key: "logs.moderation", type: "boolean", default: true },
    { name: "bank", key: "logs.bank", type: "boolean", default: true },
    { name: "tickets", key: "logs.tickets", type: "boolean", default: true }
  ]
};

export function findOption(category: string, name: string): SettingOption | undefined {
  return (SETTINGS as Record<string, SettingOption[]>)[category]?.find((o) => o.name === name);
}

export function allOptions(): SettingOption[] {
  return Object.values(SETTINGS).flat();
}

export type ParseResult = { ok: true; value: boolean | number | string | null } | { ok: false; error: "invalid_boolean" | "invalid_integer" | "out_of_range" | "too_long" | "invalid_enum" | "invalid_id" };

const TRUE = ["ja", "yes", "true", "an", "on", "1", "ein"];
const FALSE = ["nein", "no", "false", "aus", "off", "0"];

/** Wandelt die Texteingabe des Benutzers in den Wert um und prüft Typ und Grenzen. Kanäle und Rollen: ID, <#id> oder <@&id>. */
export function parseSetting(option: SettingOption, raw: string): ParseResult {
  const text = raw.trim();
  switch (option.type) {
    case "boolean": {
      const l = text.toLowerCase();
      if (TRUE.includes(l)) return { ok: true, value: true };
      if (FALSE.includes(l)) return { ok: true, value: false };
      return { ok: false, error: "invalid_boolean" };
    }
    case "integer": {
      if (!/^-?\d+$/.test(text.replace(/[._\s]/g, ""))) return { ok: false, error: "invalid_integer" };
      const n = Number(text.replace(/[._\s]/g, ""));
      if (!Number.isSafeInteger(n) || (option.min !== undefined && n < option.min) || (option.max !== undefined && n > option.max)) {
        return { ok: false, error: "out_of_range" };
      }
      return { ok: true, value: n };
    }
    case "string": {
      if (option.maxLength !== undefined && text.length > option.maxLength) return { ok: false, error: "too_long" };
      return { ok: true, value: text };
    }
    case "enum": {
      const l = text.toLowerCase();
      return option.values?.includes(l) ? { ok: true, value: l } : { ok: false, error: "invalid_enum" };
    }
    case "channel":
    case "role": {
      if (text === "" || text === "-" || text.toLowerCase() === "keine") return { ok: true, value: null };
      const m = text.match(/^<(?:#|@&)(\d{15,25})>$/) ?? text.match(/^(\d{15,25})$/);
      return m?.[1] ? { ok: true, value: m[1] } : { ok: false, error: "invalid_id" };
    }
  }
}

/** Anzeige eines Wertes für Embeds und Antworten. */
export function formatSetting(option: SettingOption, value: unknown): string {
  if (value === null || value === undefined || value === "") return "–";
  if (option.type === "boolean") return value ? "✔" : "✘";
  if (option.type === "channel") return `<#${String(value)}>`;
  if (option.type === "role") return `<@&${String(value)}>`;
  return String(value);
}
