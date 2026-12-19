import type { Db } from "@zdc/db";
import { ActionError } from "../core/action.js";
import type { Ctx } from "../core/ctx.js";
import { getSetting } from "../core/settings-store.js";
import { CasinoError, type Limits } from "../bank/casino.js";
import { BankError } from "../bank/ledger.js";

export interface Economy {
  currency: string;
  startBalance: bigint;
  dailyReward: bigint;
  transferCooldown: number;
  limits: Limits;
}

export async function loadEconomy(db: Db, guildId: string): Promise<Economy> {
  const get = <T>(key: string) => getSetting<T>(db, guildId, key);
  const [currency, start, daily, transferCd, maxBet, lossLimit, cooldown] = await Promise.all([
    get<string>("bank.currency_name"),
    get<number>("bank.start_balance"),
    get<number>("bank.daily_reward"),
    get<number>("bank.transfer_cooldown_seconds"),
    get<number>("casino.max_bet"),
    get<number>("casino.daily_loss_limit"),
    get<number>("casino.cooldown_seconds")
  ]);
  return {
    currency,
    startBalance: BigInt(start),
    dailyReward: BigInt(daily),
    transferCooldown: transferCd,
    limits: { maxBet: BigInt(maxBet), dailyLossLimit: BigInt(lossLimit), cooldownSeconds: cooldown, startBalance: BigInt(start) }
  };
}

export function money(amount: bigint | number | string, currency: string): string {
  return `${BigInt(amount).toLocaleString("de-DE")} ${currency}`;
}

export function formatWait(ctx: Pick<Ctx, "locale">, seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const parts = [h ? `${h} h` : "", m ? `${m} min` : "", !h && s ? `${s} s` : ""].filter(Boolean);
  return parts.join(" ") || "1 s";
}

/** Übersetzt Fehler der Bank- und Casino-Logik in ActionErrors mit sprachabhängigem Text. */
export async function mapErrors<T>(ctx: Ctx, currency: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof BankError) {
      if (e.code === "insufficient_funds") throw new ActionError("bank.insufficient", { balance: money(String(e.detail.balance ?? "0"), currency) });
      if (e.code === "invalid_amount") throw new ActionError("bank.invalid_amount");
      if (e.code === "self_transfer") throw new ActionError("bank.self_transfer");
      if (e.code === "cooldown") throw new ActionError("bank.cooldown", { time: formatWait(ctx, Number(e.detail.seconds)) });
    }
    if (e instanceof CasinoError) {
      const d = e.detail;
      if (e.code === "max_bet") throw new ActionError("casino.max_bet", { max: money(String(d.max), currency) });
      if (e.code === "daily_limit") throw new ActionError("casino.daily_limit", { limit: money(String(d.limit), currency) });
      if (e.code === "cooldown") throw new ActionError("casino.cooldown", { seconds: Number(d.seconds) });
      throw new ActionError(`casino.${e.code}` as never);
    }
    throw e;
  }
}
