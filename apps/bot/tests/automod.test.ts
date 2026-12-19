import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, emojiKey } from "../src/actions/automod.js";
import { SlidingCounter, pickStep, violates } from "../src/events/automod.js";

const rule = (type: "links" | "words" | "mentions", over: object = {}) => ({ type, config: { ...DEFAULT_CONFIG[type], ...over } });

describe("Auto-Mod Regeln", () => {
  it("Links: nur erlaubte Domains (inkl. Subdomains)", () => {
    const r = rule("links", { list: ["youtube.com"] });
    expect(violates(r, { content: "schau https://www.youtube.com/x", mentions: 0 })).toBe(false);
    expect(violates(r, { content: "https://music.youtube.com", mentions: 0 })).toBe(false);
    expect(violates(r, { content: "https://evil.com/youtube.com", mentions: 0 })).toBe(true);
    expect(violates(r, { content: "kein link", mentions: 0 })).toBe(false);
  });
  it("Wörter: ganze Wörter, ohne Groß/Klein, Sonderzeichen sicher", () => {
    const r = rule("words", { list: ["dumm", "c++"] });
    expect(violates(r, { content: "Du bist DUMM!", mentions: 0 })).toBe(true);
    expect(violates(r, { content: "dummerweise", mentions: 0 })).toBe(false);
    expect(violates(r, { content: "ich mag c++ sehr", mentions: 0 })).toBe(true);
  });
  it("Erwähnungen: ab Limit", () => {
    const r = rule("mentions", { limit: 5 });
    expect(violates(r, { content: "", mentions: 4 })).toBe(false);
    expect(violates(r, { content: "", mentions: 5 })).toBe(true);
  });
  it("Stufen: höchste erreichte Stufe", () => {
    const r = { config: DEFAULT_CONFIG.spam };
    expect(pickStep(r, 1)?.action).toBe("warn");
    expect(pickStep(r, 2)?.action).toBe("warn");
    expect(pickStep(r, 3)?.action).toBe("timeout");
    expect(pickStep(r, 9)?.action).toBe("kick");
    expect(pickStep({ config: { ...DEFAULT_CONFIG.spam, steps: [] } }, 3)).toBeNull();
  });
  it("Zähler: Fenster wird eingehalten", () => {
    const c = new SlidingCounter();
    expect(c.hit("a", 1000, 0)).toBe(1);
    expect(c.hit("a", 1000, 500)).toBe(2);
    expect(c.hit("a", 1000, 1600)).toBe(1);
  });
  it("Emoji-Schlüssel", () => {
    expect(emojiKey("<:blob:123456789012345678>")).toBe("123456789012345678");
    expect(emojiKey(" ✅ ")).toBe("✅");
  });
});
