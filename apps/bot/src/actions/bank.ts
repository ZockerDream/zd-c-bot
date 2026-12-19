import { z } from "zod";
import { randomUUID } from "node:crypto";
import { ActionError, defineAction } from "../core/action.js";
import { writeAudit } from "../core/audit.js";
import { ID_PATTERN } from "../core/guild-utils.js";
import { book, claimDaily, getBalance, leaderboard, transfer } from "../bank/ledger.js";
import { loadEconomy, mapErrors, money } from "./economy.js";

const userId = z.string().regex(ID_PATTERN);
const amount = z.number().int().min(1).max(1_000_000_000);

export const bankBalance = defineAction({
  name: "bank.balance",
  rights: "public",
  input: z.object({ userId }),
  command: "/bank konto",
  dashboard: "offen",
  async run(ctx, input) {
    const eco = await loadEconomy(ctx.db, ctx.guildId);
    const balance = await getBalance(ctx.db, ctx.guildId, input.userId, eco.startBalance);
    return { balance: money(balance, eco.currency) };
  }
});

export const bankDaily = defineAction({
  name: "bank.daily",
  rights: "public",
  input: z.object({}),
  command: "/bank taeglich",
  dashboard: "offen",
  async run(ctx) {
    const eco = await loadEconomy(ctx.db, ctx.guildId);
    const r = await mapErrors(ctx, eco.currency, () => claimDaily(ctx.db, { guildId: ctx.guildId, userId: ctx.actorId, reward: eco.dailyReward, startBalance: eco.startBalance }));
    return { reward: money(eco.dailyReward, eco.currency), balance: money(r.balance, eco.currency) };
  }
});

export const bankTransfer = defineAction({
  name: "bank.transfer",
  rights: "public",
  input: z.object({ toUserId: userId, amount, key: z.string().min(8).max(80) }),
  command: "/bank ueberweisung",
  dashboard: "offen",
  async run(ctx, input) {
    if (input.toUserId === ctx.client.user?.id) throw new ActionError("bank.bot_account");
    const eco = await loadEconomy(ctx.db, ctx.guildId);
    const r = await mapErrors(ctx, eco.currency, () =>
      transfer(ctx.db, { guildId: ctx.guildId, from: ctx.actorId, to: input.toUserId, amount: BigInt(input.amount), key: `transfer:${ctx.guildId}:${input.key}`, startBalance: eco.startBalance, cooldownSeconds: eco.transferCooldown })
    );
    await writeAudit(ctx.db, ctx.client, {
      guildId: ctx.guildId,
      actorType: "user",
      actorId: ctx.actorId,
      source: "command",
      eventType: "bank.transfer",
      targetType: "user",
      targetId: input.toUserId,
      payload: { amount: input.amount },
      group: "bank"
    });
    return { balance: money(r.balance, eco.currency), amount: money(input.amount, eco.currency) };
  }
});

export const bankLeaderboard = defineAction({
  name: "bank.leaderboard",
  rights: "public",
  input: z.object({}),
  command: "/bank rangliste",
  dashboard: "offen",
  async run(ctx) {
    const eco = await loadEconomy(ctx.db, ctx.guildId);
    const rows = await leaderboard(ctx.db, ctx.guildId, 10);
    return { rows: rows.map((r) => ({ userId: r.userId, balance: money(r.balance, eco.currency) })) };
  }
});

/** Korrektur durch die Verwaltung. Sie läuft wie jede Buchung über das Ledger, nie als direkte Saldoänderung. */
export const bankAdjust = defineAction({
  name: "bank.adjust",
  rights: "admin",
  input: z.object({ userId, delta: z.number().int().min(-1_000_000_000).max(1_000_000_000), reason: z.string().max(200).optional() }),
  command: "/bank korrektur",
  dashboard: "offen",
  async run(ctx, input) {
    if (input.delta === 0) throw new ActionError("bank.adjust_zero");
    const eco = await loadEconomy(ctx.db, ctx.guildId);
    const r = await mapErrors(ctx, eco.currency, () =>
      book(ctx.db, { guildId: ctx.guildId, userId: input.userId, delta: BigInt(input.delta), reason: "adjustment", refId: ctx.actorId, idempotencyKey: `adjust:${ctx.guildId}:${randomUUID()}`, startBalance: eco.startBalance })
    );
    await writeAudit(ctx.db, ctx.client, {
      guildId: ctx.guildId,
      actorType: ctx.source === "dashboard" ? "dashboard" : "user",
      actorId: ctx.actorId,
      source: ctx.source === "dashboard" ? "dashboard" : "command",
      eventType: "bank.adjusted",
      targetType: "user",
      targetId: input.userId,
      payload: { delta: input.delta, reason: input.reason ?? null },
      group: "bank"
    });
    return { balance: money(r.balance, eco.currency), delta: money(input.delta, eco.currency) };
  }
});
