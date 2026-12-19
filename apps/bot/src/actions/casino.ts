import { z } from "zod";
import { ActionError, defineAction } from "../core/action.js";
import { writeAudit } from "../core/audit.js";
import { getSetting } from "../core/settings-store.js";
import { actBlackjack, playRoulette, startBlackjack, type BlackjackView } from "../bank/casino.js";
import { getBalance } from "../bank/ledger.js";
import { ROULETTE_KINDS, cryptoRng, rouletteColor, type RouletteBet } from "../bank/games.js";
import { loadEconomy, mapErrors, money } from "./economy.js";

const stake = z.number().int().min(1).max(1_000_000_000);

async function requireEnabled(ctx: { db: Parameters<typeof getSetting>[0]; guildId: string }, key: "casino.blackjack" | "casino.roulette") {
  if (!(await getSetting<boolean>(ctx.db, ctx.guildId, key))) throw new ActionError("casino.disabled");
}

export const casinoRoulette = defineAction({
  name: "casino.roulette",
  rights: "public",
  input: z.object({ stake, kind: z.enum(ROULETTE_KINDS), number: z.number().int().min(0).max(36).optional() }),
  command: "/casino roulette",
  dashboard: "offen",
  async run(ctx, input) {
    await requireEnabled(ctx, "casino.roulette");
    if (input.kind === "zahl" && input.number === undefined) throw new ActionError("casino.need_number");
    const eco = await loadEconomy(ctx.db, ctx.guildId);
    const bet = (input.kind === "zahl" ? { kind: "zahl", n: input.number! } : { kind: input.kind }) as RouletteBet;
    const r = await mapErrors(ctx, eco.currency, () => playRoulette(ctx.db, { guildId: ctx.guildId, userId: ctx.actorId, stake: BigInt(input.stake), bet, limits: eco.limits, rng: cryptoRng }));
    const balance = await getBalance(ctx.db, ctx.guildId, ctx.actorId, eco.startBalance);
    await writeAudit(ctx.db, null, { guildId: ctx.guildId, actorType: "user", actorId: ctx.actorId, source: "command", eventType: "casino.roulette", targetType: "round", targetId: r.id.toString(), payload: { stake: input.stake, bet, result: r.result, payout: r.payout.toString() }, group: "bank" });
    return {
      result: r.result,
      color: rouletteColor(r.result),
      bet,
      stake: money(input.stake, eco.currency),
      payout: money(r.payout, eco.currency),
      profit: money(r.payout - BigInt(input.stake), eco.currency),
      won: r.payout > 0n,
      balance: money(balance, eco.currency)
    };
  }
});

export interface BlackjackResult {
  roundId: string;
  player: number[];
  dealer: number[];
  finished: boolean;
  outcome?: string;
  stake: string;
  payout?: string;
  balance: string;
  canDouble: boolean;
}

async function viewToResult(ctx: { db: any; guildId: string; actorId: string }, v: BlackjackView, eco: Awaited<ReturnType<typeof loadEconomy>>): Promise<BlackjackResult> {
  const balance = await getBalance(ctx.db, ctx.guildId, ctx.actorId, eco.startBalance);
  return {
    roundId: v.id.toString(),
    player: v.state.player,
    dealer: v.state.dealer,
    finished: v.finished,
    outcome: v.outcome,
    stake: money(v.stake, eco.currency),
    payout: v.payout !== undefined ? money(v.payout, eco.currency) : undefined,
    balance: money(balance, eco.currency),
    canDouble: !v.finished && v.state.player.length === 2 && !v.state.doubled && balance >= v.stake
  };
}

export const casinoBlackjackStart = defineAction({
  name: "casino.blackjack_start",
  rights: "public",
  input: z.object({ stake }),
  command: "/casino blackjack",
  dashboard: "offen",
  async run(ctx, input) {
    await requireEnabled(ctx, "casino.blackjack");
    const eco = await loadEconomy(ctx.db, ctx.guildId);
    const v = await mapErrors(ctx, eco.currency, () => startBlackjack(ctx.db, { guildId: ctx.guildId, userId: ctx.actorId, stake: BigInt(input.stake), limits: eco.limits, rng: cryptoRng }));
    await writeAudit(ctx.db, null, { guildId: ctx.guildId, actorType: "user", actorId: ctx.actorId, source: "command", eventType: "casino.blackjack_start", targetType: "round", targetId: v.id.toString(), payload: { stake: input.stake }, group: "bank" });
    return viewToResult(ctx, v, eco);
  }
});

export const casinoBlackjackAct = defineAction({
  name: "casino.blackjack_act",
  rights: "public",
  input: z.object({ roundId: z.string().regex(/^\d{1,18}$/), move: z.enum(["hit", "stand", "double"]) }),
  command: "/casino blackjack (Buttons Karte, Halten, Verdoppeln)",
  dashboard: "offen",
  async run(ctx, input) {
    const eco = await loadEconomy(ctx.db, ctx.guildId);
    const v = await mapErrors(ctx, eco.currency, () => actBlackjack(ctx.db, { guildId: ctx.guildId, userId: ctx.actorId, roundId: BigInt(input.roundId), move: input.move, limits: eco.limits, rng: cryptoRng }));
    if (v.finished) {
      await writeAudit(ctx.db, null, { guildId: ctx.guildId, actorType: "user", actorId: ctx.actorId, source: "command", eventType: "casino.blackjack_end", targetType: "round", targetId: v.id.toString(), payload: { outcome: v.outcome, stake: v.stake.toString(), payout: v.payout?.toString() }, group: "bank" });
    }
    return viewToResult(ctx, v, eco);
  }
});
