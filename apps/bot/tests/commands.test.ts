import { describe, expect, it } from "vitest";
import { dictionaries } from "@zdc/shared";

const { de, en } = dictionaries;
import { actions } from "../src/actions/index.js";
import { commands } from "../src/commands/index.js";

interface Opt {
  name: string;
  description: string;
  type: number;
  options?: Opt[];
  name_localizations?: Record<string, string>;
  description_localizations?: Record<string, string>;
}
const json = commands.map((c) => c.data.toJSON() as unknown as Opt);
const NAME = /^[\p{Ll}\p{N}_-]{1,32}$/u;

function walk(o: Opt, path: string, out: string[]): void {
  if (!NAME.test(o.name)) out.push(`${path}: ungültiger Name ${o.name}`);
  if (!o.description || o.description.length > 100) out.push(`${path}: Beschreibung leer oder über 100 Zeichen`);
  for (const [l, v] of Object.entries(o.name_localizations ?? {})) if (!NAME.test(v)) out.push(`${path}: ungültiger Name (${l}) ${v}`);
  for (const [l, v] of Object.entries(o.description_localizations ?? {})) if (v.length > 100) out.push(`${path}: Beschreibung (${l}) zu lang`);
  (o.options ?? []).forEach((c) => walk(c, `${path} ${c.name}`, out));
}

describe("Befehle", () => {
  it("alle Namen und Beschreibungen erfüllen die Discord-Grenzen", () => {
    const problems: string[] = [];
    json.forEach((c) => walk(c, `/${c.name}`, problems));
    expect(problems).toEqual([]);
  });
  it("Befehlsnamen sind eindeutig und höchstens 100", () => {
    const names = json.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBeLessThanOrEqual(100);
  });
  it("jede Aktion verweist auf einen existierenden Slash-Command (Parität)", () => {
    const missing: string[] = [];
    for (const a of actions) {
      const [cmd, ...rest] = a.command.replace(/^\//, "").split(" ");
      const found = json.find((c) => c.name === cmd || c.name_localizations && Object.values(c.name_localizations).includes(cmd!));
      if (!found) {
        missing.push(`${a.name}: ${a.command}`);
        continue;
      }
      // Hat der Befehl Unterbefehle (Typ 1), muss der genannte existieren. Der Rest der Angabe ist nur Erklärung.
      const subs = (found.options ?? []).filter((o) => o.type === 1);
      if (subs.length && rest[0] && !subs.some((o) => o.name === rest[0])) missing.push(`${a.name}: ${a.command} (Unterbefehl fehlt)`);
    }
    expect(missing).toEqual([]);
  });
  it("Aktionsnamen sind eindeutig", () => {
    const names = actions.map((a) => a.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("Sprachdateien", () => {
  it("Deutsch und Englisch haben dieselben Schlüssel", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(de).sort());
  });
  it("keine leeren Texte, gleiche Platzhalter", () => {
    const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
    const bad = Object.keys(de).filter((k) => {
      const d = (de as Record<string, string>)[k]!;
      const e = (en as Record<string, string>)[k]!;
      return !d || !e || ph(d) !== ph(e);
    });
    expect(bad).toEqual([]);
  });
});
