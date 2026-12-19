import { and, desc, eq, sql } from "drizzle-orm";
import { bankAccounts, bankLedger, type Db } from "@zdc/db";

/** Fehler der Bank-Logik. `code` wird von den Aktionen in übersetzte Meldungen umgesetzt. */
export class BankError extends Error {
  constructor(
    public code: "insufficient_funds" | "invalid_amount" | "cooldown" | "self_transfer",
    public detail: Record<string, string | number> = {}
  ) {
    super(code);
  }
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export interface BookInput {
  guildId: string;
  userId: string;
  delta: bigint;
  reason: string;
  idempotencyKey: string;
  refId?: string;
  /** Startguthaben, falls das Konto noch nicht existiert. */
  startBalance: bigint;
}

/** Legt das Konto bei Bedarf an (mit Startguthaben als eigener Ledger-Eintrag) und sperrt die Zeile. */
async function lockAccount(tx: Tx, guildId: string, userId: string, startBalance: bigint) {
  const inserted = await tx.insert(bankAccounts).values({ guildId, userId, balance: 0n }).onConflictDoNothing().returning();
  const [row] = await tx
    .select()
    .from(bankAccounts)
    .where(and(eq(bankAccounts.guildId, guildId), eq(bankAccounts.userId, userId)))
    .for("update");
  if (!row) throw new Error("Konto nicht gefunden");
  if (inserted.length > 0 && startBalance > 0n) {
    await tx.update(bankAccounts).set({ balance: startBalance, updatedAt: new Date() }).where(and(eq(bankAccounts.guildId, guildId), eq(bankAccounts.userId, userId)));
    await tx.insert(bankLedger).values({
      guildId,
      accountUserId: userId,
      delta: startBalance,
      balanceAfter: startBalance,
      reason: "start",
      idempotencyKey: `start:${guildId}:${userId}`
    });
    return { ...row, balance: startBalance };
  }
  return row;
}

/** Führt `fn` mit gesperrtem Konto in einer Transaktion aus. So lassen sich Cooldowns und Limits ohne Wettlauf prüfen. */
export async function withLockedAccount<T>(db: Db, guildId: string, userId: string, startBalance: bigint, fn: (tx: Tx, balance: bigint) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    const account = await lockAccount(tx, guildId, userId, startBalance);
    return fn(tx, account.balance);
  });
}

/** Bucht innerhalb einer laufenden Transaktion. Doppelte Schlüssel buchen nicht erneut. */
async function bookInTx(tx: Tx, input: BookInput): Promise<{ balance: bigint; duplicate: boolean }> {
  const account = await lockAccount(tx, input.guildId, input.userId, input.startBalance);
  const [existing] = await tx.select().from(bankLedger).where(eq(bankLedger.idempotencyKey, input.idempotencyKey));
  if (existing) return { balance: account.balance, duplicate: true };
  const next = account.balance + input.delta;
  if (next < 0n) throw new BankError("insufficient_funds", { balance: account.balance.toString() });
  await tx
    .update(bankAccounts)
    .set({ balance: next, updatedAt: new Date() })
    .where(and(eq(bankAccounts.guildId, input.guildId), eq(bankAccounts.userId, input.userId)));
  await tx.insert(bankLedger).values({
    guildId: input.guildId,
    accountUserId: input.userId,
    delta: input.delta,
    balanceAfter: next,
    reason: input.reason,
    refId: input.refId ?? null,
    idempotencyKey: input.idempotencyKey
  });
  return { balance: next, duplicate: false };
}

export { bookInTx };
export type { Tx };

/** Eine Buchung in eigener Transaktion. */
export async function book(db: Db, input: BookInput): Promise<{ balance: bigint; duplicate: boolean }> {
  return db.transaction((tx) => bookInTx(tx, input));
}

export async function getBalance(db: Db, guildId: string, userId: string, startBalance: bigint): Promise<bigint> {
  const [row] = await db.select().from(bankAccounts).where(and(eq(bankAccounts.guildId, guildId), eq(bankAccounts.userId, userId)));
  return row ? row.balance : startBalance;
}

/** Überweisung: beide Konten in fester Reihenfolge sperren (kein Deadlock), zwei Ledger-Einträge, eine Transaktion. */
export async function transfer(
  db: Db,
  p: { guildId: string; from: string; to: string; amount: bigint; key: string; startBalance: bigint; cooldownSeconds: number }
): Promise<{ balance: bigint }> {
  if (p.amount <= 0n) throw new BankError("invalid_amount");
  if (p.from === p.to) throw new BankError("self_transfer");
  return db.transaction(async (tx) => {
    const [first, second] = [p.from, p.to].sort();
    await lockAccount(tx, p.guildId, first!, p.startBalance);
    await lockAccount(tx, p.guildId, second!, p.startBalance);
    if (p.cooldownSeconds > 0) {
      const [last] = await tx
        .select({ at: bankLedger.createdAt })
        .from(bankLedger)
        .where(and(eq(bankLedger.guildId, p.guildId), eq(bankLedger.accountUserId, p.from), eq(bankLedger.reason, "transfer_out")))
        .orderBy(desc(bankLedger.createdAt))
        .limit(1);
      if (last) {
        const wait = p.cooldownSeconds - Math.floor((Date.now() - last.at.getTime()) / 1000);
        if (wait > 0) throw new BankError("cooldown", { seconds: wait });
      }
    }
    const out = await bookInTx(tx, { guildId: p.guildId, userId: p.from, delta: -p.amount, reason: "transfer_out", refId: p.to, idempotencyKey: `${p.key}:out`, startBalance: p.startBalance });
    await bookInTx(tx, { guildId: p.guildId, userId: p.to, delta: p.amount, reason: "transfer_in", refId: p.from, idempotencyKey: `${p.key}:in`, startBalance: p.startBalance });
    return { balance: out.balance };
  });
}

/** Tägliche Gutschrift. Der Cooldown (24 Stunden) steht als Zeitstempel in der Datenbank. */
export async function claimDaily(
  db: Db,
  p: { guildId: string; userId: string; reward: bigint; startBalance: bigint }
): Promise<{ balance: bigint }> {
  return db.transaction(async (tx) => {
    const account = await lockAccount(tx, p.guildId, p.userId, p.startBalance);
    if (account.lastDailyAt) {
      const wait = 24 * 3600 - Math.floor((Date.now() - account.lastDailyAt.getTime()) / 1000);
      if (wait > 0) throw new BankError("cooldown", { seconds: wait });
    }
    const key = `daily:${p.guildId}:${p.userId}:${new Date().toISOString().slice(0, 10)}:${Date.now()}`;
    const res = await bookInTx(tx, { guildId: p.guildId, userId: p.userId, delta: p.reward, reason: "daily", idempotencyKey: key, startBalance: p.startBalance });
    await tx.update(bankAccounts).set({ lastDailyAt: new Date() }).where(and(eq(bankAccounts.guildId, p.guildId), eq(bankAccounts.userId, p.userId)));
    return { balance: res.balance };
  });
}

export async function leaderboard(db: Db, guildId: string, limit = 10) {
  return db
    .select({ userId: bankAccounts.userId, balance: bankAccounts.balance })
    .from(bankAccounts)
    .where(eq(bankAccounts.guildId, guildId))
    .orderBy(sql`${bankAccounts.balance} desc`)
    .limit(limit);
}
