import { describe, expect, it } from "vitest";
import { eq, sum } from "drizzle-orm";
import { bankAccounts, bankLedger } from "@zdc/db";
import { BankError, book, claimDaily, getBalance, transfer } from "../src/bank/ledger.js";
import { newGuildId, testDb } from "./helpers.js";

const START = 50000n;

describe("Bank-Ledger", () => {
  it("legt Konten mit Startguthaben als Ledger-Eintrag an", async () => {
    const { db } = await testDb();
    const g = newGuildId();
    const r = await book(db, { guildId: g, userId: "u1", delta: 100n, reason: "test", idempotencyKey: `${g}:a`, startBalance: START });
    expect(r.balance).toBe(START + 100n);
    const rows = await db.select().from(bankLedger).where(eq(bankLedger.guildId, g));
    expect(rows.map((x) => x.reason).sort()).toEqual(["start", "test"]);
  });

  it("bucht bei gleichem Schlüssel nur einmal (Idempotenz)", async () => {
    const { db } = await testDb();
    const g = newGuildId();
    const key = `${g}:dup`;
    const a = await book(db, { guildId: g, userId: "u1", delta: 500n, reason: "x", idempotencyKey: key, startBalance: START });
    const b = await book(db, { guildId: g, userId: "u1", delta: 500n, reason: "x", idempotencyKey: key, startBalance: START });
    expect(a.duplicate).toBe(false);
    expect(b.duplicate).toBe(true);
    expect(await getBalance(db, g, "u1", START)).toBe(START + 500n);
  });

  it("verhindert negative Salden und rollt komplett zurück", async () => {
    const { db } = await testDb();
    const g = newGuildId();
    await expect(book(db, { guildId: g, userId: "u1", delta: -(START + 1n), reason: "x", idempotencyKey: `${g}:neg`, startBalance: START })).rejects.toBeInstanceOf(BankError);
    // Das Konto darf nur den Start-Eintrag enthalten, die Buchung fehlt.
    const rows = await db.select().from(bankLedger).where(eq(bankLedger.guildId, g));
    expect(rows.filter((r) => r.reason === "x")).toHaveLength(0);
  });

  it("parallele Buchungen auf dasselbe Konto gehen nicht verloren", async () => {
    const { db } = await testDb();
    const g = newGuildId();
    await book(db, { guildId: g, userId: "u1", delta: 0n, reason: "init", idempotencyKey: `${g}:init`, startBalance: START });
    await Promise.all(Array.from({ length: 20 }, (_, i) => book(db, { guildId: g, userId: "u1", delta: -100n, reason: "p", idempotencyKey: `${g}:p${i}`, startBalance: START })));
    expect(await getBalance(db, g, "u1", START)).toBe(START - 2000n);
  });

  it("parallele Buchungen können das Guthaben nicht überziehen", async () => {
    const { db } = await testDb();
    const g = newGuildId();
    const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => book(db, { guildId: g, userId: "u1", delta: -10000n, reason: "p", idempotencyKey: `${g}:o${i}`, startBalance: START })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
    expect(await getBalance(db, g, "u1", START)).toBe(0n);
  });

  it("Summe der Ledger-Deltas entspricht dem Saldo", async () => {
    const { db } = await testDb();
    const g = newGuildId();
    await book(db, { guildId: g, userId: "u1", delta: 700n, reason: "a", idempotencyKey: `${g}:1`, startBalance: START });
    await book(db, { guildId: g, userId: "u1", delta: -300n, reason: "b", idempotencyKey: `${g}:2`, startBalance: START });
    const [s] = await db.select({ total: sum(bankLedger.delta) }).from(bankLedger).where(eq(bankLedger.guildId, g));
    expect(BigInt(s!.total!)).toBe(await getBalance(db, g, "u1", START));
  });

  it("Überweisung bucht beide Seiten atomar und prüft Guthaben und Cooldown", async () => {
    const { db } = await testDb();
    const g = newGuildId();
    const r = await transfer(db, { guildId: g, from: "a", to: "b", amount: 1000n, key: `${g}:t1`, startBalance: START, cooldownSeconds: 30 });
    expect(r.balance).toBe(START - 1000n);
    expect(await getBalance(db, g, "b", START)).toBe(START + 1000n);
    await expect(transfer(db, { guildId: g, from: "a", to: "b", amount: 1n, key: `${g}:t2`, startBalance: START, cooldownSeconds: 30 })).rejects.toMatchObject({ code: "cooldown" });
    await expect(transfer(db, { guildId: g, from: "b", to: "a", amount: START * 10n, key: `${g}:t3`, startBalance: START, cooldownSeconds: 0 })).rejects.toMatchObject({ code: "insufficient_funds" });
    await expect(transfer(db, { guildId: g, from: "a", to: "a", amount: 1n, key: `${g}:t4`, startBalance: START, cooldownSeconds: 0 })).rejects.toMatchObject({ code: "self_transfer" });
    const accounts = await db.select().from(bankAccounts).where(eq(bankAccounts.guildId, g));
    expect(accounts.reduce((a, x) => a + x.balance, 0n)).toBe(START * 2n);
  });

  it("Täglich nur einmal pro 24 Stunden, auch parallel", async () => {
    const { db } = await testDb();
    const g = newGuildId();
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => claimDaily(db, { guildId: g, userId: "u1", reward: 2500n, startBalance: START })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await getBalance(db, g, "u1", START)).toBe(START + 2500n);
  });
});
