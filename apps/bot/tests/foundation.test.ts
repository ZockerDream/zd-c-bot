import { describe, expect, it } from "vitest";
import { CATEGORIES, SETTINGS, allOptions, parseSetting, t, type MessageKey } from "@zdc/shared";
import { de } from "../../../packages/shared/src/i18n/de.js";
import { en } from "../../../packages/shared/src/i18n/en.js";
import { actions } from "../src/actions/index.js";
import { commands } from "../src/commands/index.js";

describe("Slash-Commands", () => {
  it("lassen sich alle serialisieren (Namen, Optionen, Limits gültig)", () => {
    for (const c of commands) {
      const json = c.data.toJSON() as { name: string; options?: unknown[] };
      expect(json.name).toMatch(/^[\p{Ll}\p{N}_-]{1,32}$/u);
      expect((json.options ?? []).length).toBeLessThanOrEqual(25);
    }
    expect(commands.length).toBeLessThanOrEqual(100);
  });
});

describe("Sprachdateien", () => {
  it("de und en haben dieselben Schlüssel und keine leeren Texte", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(de).sort());
    for (const k of Object.keys(de)) {
      expect(de[k as MessageKey].length).toBeGreaterThan(0);
      expect(en[k as MessageKey].length).toBeGreaterThan(0);
    }
  });
  it("jede Kategorie und Option hat einen Text", () => {
    for (const c of CATEGORIES) expect(de[`cat.${c}` as MessageKey]).toBeTruthy();
    for (const o of allOptions()) expect(de[`opt.${o.name}` as MessageKey]).toBeTruthy();
  });
  it("ersetzt Platzhalter", () => {
    expect(t("de", "settings.set", { option: "A", value: "B" })).toBe("A wurde auf B gesetzt.");
  });
});

describe("Einstellungs-Schema", () => {
  it("Schlüssel sind eindeutig", () => {
    const keys = allOptions().map((o) => o.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("parst Werte mit Grenzen", () => {
    const max = SETTINGS.casino.find((o) => o.name === "max_einsatz")!;
    expect(parseSetting(max, "5.000")).toEqual({ ok: true, value: 5000 });
    expect(parseSetting(max, "0")).toEqual({ ok: false, error: "out_of_range" });
    expect(parseSetting(max, "abc")).toEqual({ ok: false, error: "invalid_integer" });
    const sw = SETTINGS.casino.find((o) => o.name === "blackjack")!;
    expect(parseSetting(sw, "Nein")).toEqual({ ok: true, value: false });
    expect(parseSetting(sw, "vielleicht")).toEqual({ ok: false, error: "invalid_boolean" });
    const lang = SETTINGS.sprache[0]!;
    expect(parseSetting(lang, "EN")).toEqual({ ok: true, value: "en" });
    const role = SETTINGS.allgemein.find((o) => o.name === "verwaltungsrolle")!;
    expect(parseSetting(role, "<@&123456789012345678>")).toEqual({ ok: true, value: "123456789012345678" });
    expect(parseSetting(role, "")).toEqual({ ok: true, value: null });
  });
});

describe("Aktions-Register", () => {
  it("jede Aktion hat einen Slash-Command", () => {
    for (const a of actions) expect(a.command.startsWith("/"), a.name).toBe(true);
  });
  it("meldet Aktionen ohne Dashboard-Route (nur Hinweis, bis das Dashboard gebaut ist)", () => {
    const open = actions.filter((a) => a.dashboard === "offen").map((a) => a.name);
    console.log(`Dashboard offen für ${open.length} von ${actions.length} Aktionen`);
    expect(actions.length).toBeGreaterThan(0);
  });
  it("Aktionsnamen sind eindeutig", () => {
    const names = actions.map((a) => a.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
