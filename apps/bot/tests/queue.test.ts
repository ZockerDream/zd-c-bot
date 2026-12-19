import { describe, expect, it } from "vitest";
import { MAX_QUEUE, TrackQueue, endDecision, formatLength, type QueueTrack } from "../src/music/queue.js";

const tr = (n: number): QueueTrack => ({ encoded: `e${n}`, title: `T${n}`, author: "A", uri: null, lengthMs: 1000 * n, isStream: false, artworkUrl: null, requestedBy: "1" });
const titles = (q: TrackQueue) => q.upcoming.map((t) => t.title);

describe("TrackQueue", () => {
  it("spielt der Reihe nach und endet leer", () => {
    const q = new TrackQueue();
    q.add([tr(1), tr(2)]);
    expect(q.advance()?.title).toBe("T1");
    expect(q.advance()?.title).toBe("T2");
    expect(q.advance()).toBeNull();
    expect(q.current).toBeNull();
  });
  it("loop=track wiederholt, Überspringen geht trotzdem weiter", () => {
    const q = new TrackQueue();
    q.add([tr(1), tr(2)]);
    q.advance();
    q.loop = "track";
    expect(q.advance()?.title).toBe("T1");
    expect(q.advance(true)?.title).toBe("T2");
  });
  it("loop=queue beginnt von vorn", () => {
    const q = new TrackQueue();
    q.add([tr(1), tr(2)]);
    q.loop = "queue";
    expect([q.advance(), q.advance(), q.advance(), q.advance()].map((t) => t?.title)).toEqual(["T1", "T2", "T1", "T2"]);
  });
  it("entfernen und mischen verlieren nichts", () => {
    const q = new TrackQueue();
    q.add([1, 2, 3, 4, 5].map(tr));
    expect(q.remove(2)?.title).toBe("T2");
    expect(q.remove(9)).toBeNull();
    q.shuffle();
    expect(titles(q).sort()).toEqual(["T1", "T3", "T4", "T5"]);
  });
  it("Obergrenze der Warteschlange", () => {
    const q = new TrackQueue();
    expect(q.add(Array.from({ length: MAX_QUEUE + 10 }, (_, i) => tr(i)))).toBe(MAX_QUEUE);
    expect(q.add([tr(1)])).toBe(0);
  });
  it("Zeitformat", () => {
    expect(formatLength(65_000)).toBe("1:05");
    expect(formatLength(3_725_000)).toBe("1:02:05");
    expect(formatLength(0, true)).toBe("LIVE");
  });
});

describe("Titelende", () => {
  it("nur finished und loadFailed rücken vor, ein Fehler genau einmal", () => {
    expect(endDecision("finished")).toEqual({ advance: true, skipped: false });
    expect(endDecision("loadFailed")).toEqual({ advance: true, skipped: true });
    for (const r of ["replaced", "stopped", "cleanup"]) expect(endDecision(r).advance).toBe(false);
  });
  it("loadFailed bei loop=track springt zum nächsten Titel statt zu wiederholen", () => {
    const q = new TrackQueue();
    q.add([tr(1), tr(2)]);
    q.advance();
    q.loop = "track";
    const d = endDecision("loadFailed");
    expect(q.advance(d.skipped)?.title).toBe("T2");
  });
});
