import { and, eq, gt, sql } from "drizzle-orm";
import { gameRounds, type Db } from "@zdc/db";
import { BankError, bookInTx, withLockedAccount } from "./ledger.js";
import {
  blackjackPayout,
  dealerPlay,
  drawCard,
  handValue,
  isBlackjack,
  judge,
  rouletteMultiplier,
  spinRoulette,
  type BlackjackOutcome,
  type Rng,
  type RouletteBet
} from "./games.js";

export class CasinoError extends Error {
  constructor(
    public code: "max_bet" | "daily_limit" | "cooldown" | "round_not_found" | "round_closed" | "not_your_round" | "cannot_double" | "invalid_bet",
    public detail: Record<string, string | number> = {}
  ) {
    super(code);
  }
}

export interface Limits {
  maxBet: bigint;
  dailyLossLimit: bigint;
  cooldownSeconds: number;
  startBalance: bigint;
}

export interface BlackjackState {
  player: number[];
  dealer: number[];
  doubled: boolean;
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Öffnet eine Runde: prüft Limits und Cooldown (aus Datenbank-Zeitstempeln), legt die Runde an und bucht den Einsatz, alles in einer Transaktion. */
async function openRound(tx: Tx, balance: bigint, p: { guildId: string; userId: string; game: string; stake: bigint; limits: Limits; state: unknown }) {
  void balance;
  if (p.stake <= 0n) throw new CasinoError("invalid_bet");
  if (p.stake > p.limits.maxBet) throw new CasinoError("max_bet", { max: p.limits.maxBet.toString() });
  if (p.limits.cooldownSeconds > 0) {
    const [last] = await tx
      .select({ at: gameRounds.createdAt })
      .from(gameRounds)
      .where(and(eq(gameRounds.guildId, p.guildId), eq(gameRounds.userId, p.userId)))
      .orderBy(sql`${gameRounds.createdAt} desc`)
      .limit(1);
    if (last) {
      const wait = p.limits.cooldownSeconds - Math.floor((Date.now() - last.at.getTime()) / 1000);
      if (wait > 0) throw new CasinoError("cooldown", { seconds: wait });
    }
  }
  const [loss] = await tx
    .select({ net: sql<string>`coalesce(sum(${gameRounds.stake} - coalesce(${gameRounds.payout}, 0)), 0)` })
    .from(gameRounds)
    .where(and(eq(gameRounds.guildId, p.guildId), eq(gameRounds.userId, p.userId), gt(gameRounds.createdAt, sql`now() - interval '24 hours'`)));
  const netLoss = BigInt(loss?.net ?? "0");
  if (netLoss + p.stake > p.limits.dailyLossLimit) throw new CasinoError("daily_limit", { limit: p.limits.dailyLossLimit.toString() });
  const [round] = await tx
    .insert(gameRounds)
    .values({ guildId: p.guildId, userId: p.userId, game: p.game, stake: p.stake, state: p.state as never })
    .returning({ id: gameRounds.id });
  const id = round!.id;
  await bookInTx(tx, { guildId: p.guildId, userId: p.userId, delta: -p.stake, reason: `${p.game}_stake`, refId: id.toString(), idempotencyKey: `round:${id}:stake`, startBalance: p.limits.startBalance });
  return id;
}

async function settle(tx: Tx, p: { id: bigint; guildId: string; userId: string; payout: bigint; state: unknown; game: string; startBalance: bigint }): Promise<bigint> {
  let balance = 0n;
  if (p.payout > 0n) {
    const r = await bookInTx(tx, { guildId: p.guildId, userId: p.userId, delta: p.payout, reason: `${p.game}_payout`, refId: p.id.toString(), idempotencyKey: `round:${p.id}:settle`, startBalance: p.startBalance });
    balance = r.balance;
  }
  await tx.update(gameRounds).set({ status: "settled", payout: p.payout, state: p.state as never, settledAt: new Date() }).where(eq(gameRounds.id, p.id));
  return balance;
}

// ---------- Roulette ----------

export async function playRoulette(db: Db, p: { guildId: string; userId: string; stake: bigint; bet: RouletteBet; limits: Limits; rng: Rng }) {
  return withLockedAccount(db, p.guildId, p.userId, p.limits.startBalance, async (tx, balance) => {
    const id = await openRound(tx, balance, { guildId: p.guildId, userId: p.userId, game: "roulette", stake: p.stake, limits: p.limits, state: { bet: p.bet } });
    const result = spinRoulette(p.rng);
    const payout = p.stake * BigInt(rouletteMultiplier(p.bet, result));
    await settle(tx, { id, guildId: p.guildId, userId: p.userId, payout, state: { bet: p.bet, result }, game: "roulette", startBalance: p.limits.startBalance });
    return { id, result, payout, stake: p.stake };
  });
}

// ---------- Blackjack ----------

export interface BlackjackView {
  id: bigint;
  state: BlackjackState;
  stake: bigint;
  finished: boolean;
  outcome?: BlackjackOutcome;
  payout?: bigint;
}

export async function startBlackjack(db: Db, p: { guildId: string; userId: string; stake: bigint; limits: Limits; rng: Rng }): Promise<BlackjackView> {
  return withLockedAccount(db, p.guildId, p.userId, p.limits.startBalance, async (tx, balance) => {
    const player = [drawCard(p.rng)];
    const dealer = [drawCard(p.rng)];
    player.push(drawCard(p.rng));
    dealer.push(drawCard(p.rng));
    const state: BlackjackState = { player, dealer, doubled: false };
    const id = await openRound(tx, balance, { guildId: p.guildId, userId: p.userId, game: "blackjack", stake: p.stake, limits: p.limits, state });
    if (isBlackjack(player)) {
      const outcome: BlackjackOutcome = isBlackjack(dealer) ? "push" : "blackjack";
      const payout = blackjackPayout(outcome, p.stake);
      await settle(tx, { id, guildId: p.guildId, userId: p.userId, payout, state: { ...state, outcome }, game: "blackjack", startBalance: p.limits.startBalance });
      return { id, state, stake: p.stake, finished: true, outcome, payout };
    }
    return { id, state, stake: p.stake, finished: false };
  });
}

export type BlackjackMove = "hit" | "stand" | "double";

/** Ein Zug. Die Runde wird gesperrt, ein doppelter Klick kann deshalb nie zweimal auszahlen. */
export async function actBlackjack(db: Db, p: { guildId: string; userId: string; roundId: bigint; move: BlackjackMove; limits: Limits; rng: Rng }): Promise<BlackjackView> {
  return withLockedAccount(db, p.guildId, p.userId, p.limits.startBalance, async (tx) => {
    const [round] = await tx.select().from(gameRounds).where(eq(gameRounds.id, p.roundId)).for("update");
    if (!round || round.guildId !== p.guildId || round.game !== "blackjack") throw new CasinoError("round_not_found");
    if (round.userId !== p.userId) throw new CasinoError("not_your_round");
    const state = round.state as BlackjackState & { outcome?: BlackjackOutcome };
    if (round.status !== "open") throw new CasinoError("round_closed");

    let stake = round.stake;
    let player = [...state.player];
    let doubled = state.doubled;
    if (p.move === "double") {
      if (player.length !== 2 || doubled) throw new CasinoError("cannot_double");
      await bookInTx(tx, { guildId: p.guildId, userId: p.userId, delta: -stake, reason: "blackjack_double", refId: p.roundId.toString(), idempotencyKey: `round:${p.roundId}:double`, startBalance: p.limits.startBalance });
      stake *= 2n;
      doubled = true;
      await tx.update(gameRounds).set({ stake }).where(eq(gameRounds.id, p.roundId));
      player.push(drawCard(p.rng));
    } else if (p.move === "hit") {
      player.push(drawCard(p.rng));
    }

    const value = handValue(player).total;
    const mustEnd = p.move !== "hit" || value >= 21;
    if (!mustEnd) {
      const next: BlackjackState = { player, dealer: state.dealer, doubled };
      await tx.update(gameRounds).set({ state: next as never }).where(eq(gameRounds.id, p.roundId));
      return { id: p.roundId, state: next, stake, finished: false };
    }
    let dealer = state.dealer;
    let outcome: BlackjackOutcome;
    if (value > 21) outcome = "bust";
    else {
      dealer = dealerPlay(state.dealer, p.rng);
      outcome = judge(player, dealer);
    }
    const payout = blackjackPayout(outcome, stake);
    const final: BlackjackState = { player, dealer, doubled };
    await settle(tx, { id: p.roundId, guildId: p.guildId, userId: p.userId, payout, state: { ...final, outcome }, game: "blackjack", startBalance: p.limits.startBalance });
    return { id: p.roundId, state: final, stake, finished: true, outcome, payout };
  });
}

export { BankError };
