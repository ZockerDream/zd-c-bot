import { randomInt } from "node:crypto";

/** Zufallsquelle. Im Betrieb kryptografisch, in Tests austauschbar. */
export interface Rng {
  /** Ganzzahl in [0, max). */
  int(max: number): number;
}
export const cryptoRng: Rng = { int: (max) => randomInt(max) };

// ---------- Roulette (europäisch, eine Null) ----------

const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export type RouletteBet =
  | { kind: "zahl"; n: number }
  | { kind: "rot" | "schwarz" | "gerade" | "ungerade" | "niedrig" | "hoch" | "dutzend1" | "dutzend2" | "dutzend3" };

export const ROULETTE_KINDS = ["zahl", "rot", "schwarz", "gerade", "ungerade", "niedrig", "hoch", "dutzend1", "dutzend2", "dutzend3"] as const;

export function rouletteColor(n: number): "gruen" | "rot" | "schwarz" {
  return n === 0 ? "gruen" : RED.has(n) ? "rot" : "schwarz";
}

/** Gesamtauszahlung als Vielfaches des Einsatzes (inklusive Einsatz). 0 = verloren. */
export function rouletteMultiplier(bet: RouletteBet, result: number): number {
  switch (bet.kind) {
    case "zahl":
      return bet.n === result ? 36 : 0;
    case "rot":
      return rouletteColor(result) === "rot" ? 2 : 0;
    case "schwarz":
      return rouletteColor(result) === "schwarz" ? 2 : 0;
    case "gerade":
      return result !== 0 && result % 2 === 0 ? 2 : 0;
    case "ungerade":
      return result % 2 === 1 ? 2 : 0;
    case "niedrig":
      return result >= 1 && result <= 18 ? 2 : 0;
    case "hoch":
      return result >= 19 && result <= 36 ? 2 : 0;
    case "dutzend1":
      return result >= 1 && result <= 12 ? 3 : 0;
    case "dutzend2":
      return result >= 13 && result <= 24 ? 3 : 0;
    case "dutzend3":
      return result >= 25 && result <= 36 ? 3 : 0;
  }
}

export function spinRoulette(rng: Rng): number {
  return rng.int(37);
}

// ---------- Blackjack ----------
// Karten sind 0..51. Rang = Karte % 13 (0 = Ass, 1..9 = 2..10, 10..12 = Bube, Dame, König).
// Es wird aus einem unendlichen Deck gezogen (jede Karte unabhängig), das ist bei serverseitigem Zufall üblich und vermeidet gespeicherte Decks.

export function drawCard(rng: Rng): number {
  return rng.int(52);
}

export function cardValue(card: number): number {
  const rank = card % 13;
  if (rank === 0) return 11;
  return rank >= 9 ? 10 : rank + 1;
}

export function handValue(cards: number[]): { total: number; soft: boolean } {
  let total = cards.reduce((a, c) => a + cardValue(c), 0);
  let aces = cards.filter((c) => c % 13 === 0).length;
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return { total, soft: aces > 0 };
}

export const isBlackjack = (cards: number[]) => cards.length === 2 && handValue(cards).total === 21;

const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "B", "D", "K"];
const SUITS = ["♠", "♥", "♦", "♣"];
export const cardLabel = (card: number) => `${RANKS[card % 13]}${SUITS[Math.floor(card / 13)]}`;

export type BlackjackOutcome = "blackjack" | "win" | "push" | "lose" | "bust";

/** Gesamtauszahlung (inklusive Einsatz) für ein Ergebnis. Blackjack zahlt 3:2, ganzzahlig abgerundet. */
export function blackjackPayout(outcome: BlackjackOutcome, stake: bigint): bigint {
  switch (outcome) {
    case "blackjack":
      return stake + (stake * 3n) / 2n;
    case "win":
      return stake * 2n;
    case "push":
      return stake;
    default:
      return 0n;
  }
}

/** Der Geber zieht bis mindestens 17 und bleibt bei 17, auch bei weichen 17. */
export function dealerPlay(dealer: number[], rng: Rng): number[] {
  const hand = [...dealer];
  while (handValue(hand).total < 17) hand.push(drawCard(rng));
  return hand;
}

export function judge(player: number[], dealer: number[]): BlackjackOutcome {
  const p = handValue(player).total;
  const d = handValue(dealer).total;
  if (p > 21) return "bust";
  if (d > 21 || p > d) return "win";
  if (p === d) return "push";
  return "lose";
}
