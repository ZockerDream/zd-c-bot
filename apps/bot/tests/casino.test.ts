import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { bankLedger, gameRounds } from "@zdc/db";
import { getBalance } from "../src/bank/ledger.js";
import { actBlackjack, playRoulette, startBlackjack, type Limits } from "../src/bank/casino.js";
import { blackjackPayout, cardValue, dealerPlay, handValue, judge, rouletteColor, rouletteMultiplier, type Rng } from "../src/bank/games.js";
import { newGuildId, testDb } from "./helpers.js";

const limits: Limits = { maxBet: 10000n, dailyLossLimit: 100000n, cooldownSeconds: 0, startBalance: 50000n };
/** Zufallsquelle mit festen Ergebnissen, in der Reihenfolge der Aufrufe. */
const scripted = (values: number[]): Rng => {
  let i = 0;
  return { int: () => values[i++ % values.length]! };
};
// Karten: 0 = Ass, 12 = König (10), 9 = „10“, 5 = „6“, 4 = „5“, 3 = „4“, 2 = „3“, 1 = „2“.

describe("Spiellogik", () => {
  it("Roulette-Quoten", () => {
    expect(rouletteMultiplier({ kind: "zahl", n: 17 }, 17)).toBe(36);
    expect(rouletteMultiplier({ kind: "zahl", n: 17 }, 18)).toBe(0);
    expect(rouletteMultiplier({ kind: "rot" }, 1)).toBe(2);
    expect(rouletteMultiplier({ kind: "rot" }, 0)).toBe(0);
    expect(rouletteMultiplier({ kind: "gerade" }, 0)).toBe(0);
    expect(rouletteMultiplier({ kind: "dutzend2" }, 13)).toBe(3);
    expect(rouletteMultiplier({ kind: "hoch" }, 19)).toBe(2);
    expect(rouletteColor(0)).toBe("gruen");
    expect(rouletteColor(2)).toBe("schwarz");
  });
  it("Roulette: Erwartungswert über alle 37 Felder ist je Wette 36/37 (Hausvorteil)", () => {
    const bets = [{ kind: "rot" }, { kind: "schwarz" }, { kind: "gerade" }, { kind: "ungerade" }, { kind: "niedrig" }, { kind: "hoch" }, { kind: "dutzend1" }, { kind: "dutzend2" }, { kind: "dutzend3" }, { kind: "zahl", n: 7 }] as const;
    for (const bet of bets) {
      let total = 0;
      for (let n = 0; n <= 36; n++) total += rouletteMultiplier(bet as never, n);
      expect(total, JSON.stringify(bet)).toBe(36);
    }
  });
  it("Blackjack-Werte", () => {
    expect(handValue([0, 12]).total).toBe(21);
    expect(handValue([0, 0, 9]).total).toBe(12);
    expect(handValue([12, 12, 5]).total).toBe(26);
    expect(cardValue(12)).toBe(10);
    expect(judge([12, 12], [12, 6])).toBe("win"); // 20 gegen 17
    expect(judge([12, 5], [12, 5])).toBe("push");
    expect(judge([12, 12, 5], [12, 5])).toBe("bust");
    expect(blackjackPayout("blackjack", 1001n)).toBe(1001n + 1501n);
    expect(blackjackPayout("win", 100n)).toBe(200n);
    expect(blackjackPayout("lose", 100n)).toBe(0n);
  });
  it("Geber zieht bis 17 und bleibt bei 17", () => {
    expect(dealerPlay([12, 5], scripted([12]))).toEqual([12, 5, 12]); // 16 -> 26
    expect(dealerPlay([12, 6], scripted([12]))).toEqual([12, 6]); // 17 bleibt
  });
});

describe("Roulette mit Datenbank", () => {
  it("Gewinn zahlt Einsatz mal Quote, Verlust bucht nur den Einsatz", async () => {
    const { db } = await testDb();
    const g = newGuildId();
    // Ergebnis 1 (rot): Rot gewinnt.
    const win = await playRoulette(db, { guildId: g, userId: "u", stake: 1000n, bet: { kind: "rot" }, limits, rng: scripted([1]) });
    expect(win.payout).toBe(2000n);
    expect(await getBalance(db, g, "u", 50000n)).toBe(51000n);
    const lose = await playRoulette(db, { guildId: g, userId: "u", stake: 1000n, bet: { kind: "schwarz" }, limits, rng: scripted([1]) });
    expect(lose.payout).toBe(0n);
    expect(await getBalance(db, g, "u", 50000n)).toBe(50000n);
  });
  it("lehnt Einsätze über dem Limit und ohne Guthaben ab, ohne etwas zu buchen", async () => {
    const { db } = await testDb();
    const g = newGuildId();
    await expect(playRoulette(db, { guildId: g, userId: "u", stake: 10001n, bet: { kind: "rot" }, limits, rng: scripted([1]) })).rejects.toMatchObject({ code: "max_bet" });
    const poor: Limits = { ...limits, startBalance: 500n };
    await expect(playRoulette(db, { guildId: g, userId: "p", stake: 1000n, bet: { kind: "rot" }, limits: poor, rng: scripted([1]) })).rejects.toMatchObject({ code: "insufficient_funds" });
    const rounds = await db.select().from(gameRounds).where(eq(gameRounds.guildId, g));
    expect(rounds).toHaveLength(0);
  });
  it("Cooldown und Tageslimit kommen aus der Datenbank", async () => {
    const { db } = await testDb();
    const g = newGuildId();
    const slow: Limits = { ...limits, cooldownSeconds: 60 };
    await playRoulette(db, { guildId: g, userId: "u", stake: 100n, bet: { kind: "rot" }, limits: slow, rng: scripted([2]) });
    await expect(playRoulette(db, { guildId: g, userId: "u", stake: 100n, bet: { kind: "rot" }, limits: slow, rng: scripted([2]) })).rejects.toMatchObject({ code: "cooldown" });
    const tight: Limits = { ...limits, dailyLossLimit: 1500n };
    const g2 = newGuildId();
    await playRoulette(db, { guildId: g2, userId: "u", stake: 1000n, bet: { kind: "rot" }, limits: tight, rng: scripted([2]) }); // verloren
    await expect(playRoulette(db, { guildId: g2, userId: "u", stake: 1000n, bet: { kind: "rot" }, limits: tight, rng: scripted([2]) })).rejects.toMatchObject({ code: "daily_limit" });
  });
  it("parallele Runden können das Guthaben nicht überziehen", async () => {
    const { db } = await testDb();
    const g = newGuildId();
    const small: Limits = { ...limits, startBalance: 3000n };
    const res = await Promise.allSettled(Array.from({ length: 6 }, () => playRoulette(db, { guildId: g, userId: "u", stake: 1000n, bet: { kind: "rot" }, limits: small, rng: scripted([2]) })));
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(await getBalance(db, g, "u", 3000n)).toBe(0n);
  });
});

describe("Blackjack mit Datenbank", () => {
  // Zugreihenfolge beim Start: Spieler, Geber, Spieler, Geber.
  it("Natürliches Blackjack zahlt 3:2", async () => {
    const { db } = await testDb();
    const g = newGuildId();
    const v = await startBlackjack(db, { guildId: g, userId: "u", stake: 1000n, limits, rng: scripted([0, 12, 12, 5]) }); // Spieler A+K, Geber K+6
    expect(v.finished).toBe(true);
    expect(v.outcome).toBe("blackjack");
    expect(await getBalance(db, g, "u", 50000n)).toBe(50000n + 1500n);
  });
  it("Stand: Gewinn, Doppelklick zahlt nicht doppelt", async () => {
    const { db } = await testDb();
    const g = newGuildId();
    const v = await startBlackjack(db, { guildId: g, userId: "u", stake: 1000n, limits, rng: scripted([12, 12, 9, 5]) }); // Spieler K+10 = 20, Geber K+6 = 16
    expect(v.finished).toBe(false);
    const rng = scripted([12]); // Geber zieht König: 26, Überkauf
    const results = await Promise.allSettled([
      actBlackjack(db, { guildId: g, userId: "u", roundId: v.id, move: "stand", limits, rng }),
      actBlackjack(db, { guildId: g, userId: "u", roundId: v.id, move: "stand", limits, rng })
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await getBalance(db, g, "u", 50000n)).toBe(51000n);
    const payouts = await db.select().from(bankLedger).where(eq(bankLedger.refId, v.id.toString()));
    expect(payouts.filter((r) => r.reason === "blackjack_payout")).toHaveLength(1);
  });
  it("Hit mit Überkauf verliert den Einsatz, Double verdoppelt ihn", async () => {
    const { db } = await testDb();
    const g = newGuildId();
    const a = await startBlackjack(db, { guildId: g, userId: "u", stake: 1000n, limits, rng: scripted([12, 12, 5, 5]) }); // Spieler K+6 = 16
    const bust = await actBlackjack(db, { guildId: g, userId: "u", roundId: a.id, move: "hit", limits, rng: scripted([12]) });
    expect(bust.outcome).toBe("bust");
    expect(await getBalance(db, g, "u", 50000n)).toBe(49000n);

    const g2 = newGuildId();
    const b = await startBlackjack(db, { guildId: g2, userId: "u", stake: 1000n, limits, rng: scripted([4, 12, 5, 5]) }); // Spieler 5+6 = 11, Geber K+6 = 16
    const dbl = await actBlackjack(db, { guildId: g2, userId: "u", roundId: b.id, move: "double", limits, rng: scripted([12, 12]) }); // Spieler +K = 21, Geber +K = 26
    expect(dbl.outcome).toBe("win");
    expect(dbl.stake).toBe(2000n);
    expect(await getBalance(db, g2, "u", 50000n)).toBe(50000n + 2000n);
  });
  it("fremde und beendete Runden werden abgelehnt", async () => {
    const { db } = await testDb();
    const g = newGuildId();
    const v = await startBlackjack(db, { guildId: g, userId: "u", stake: 1000n, limits, rng: scripted([12, 12, 9, 5]) });
    await expect(actBlackjack(db, { guildId: g, userId: "other", roundId: v.id, move: "stand", limits, rng: scripted([12]) })).rejects.toMatchObject({ code: "not_your_round" });
    await actBlackjack(db, { guildId: g, userId: "u", roundId: v.id, move: "stand", limits, rng: scripted([12]) });
    await expect(actBlackjack(db, { guildId: g, userId: "u", roundId: v.id, move: "hit", limits, rng: scripted([1]) })).rejects.toMatchObject({ code: "round_closed" });
  });
});
