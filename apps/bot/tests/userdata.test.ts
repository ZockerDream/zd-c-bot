import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { auditLog, bankAccounts, bankLedger, memberEvents, moderationActions, tickets, ticketCategories, ticketTranscripts } from "@zdc/db";
import { userdataDelete, userdataExport, userdataSearch, redactTranscript } from "../src/actions/userdata.js";
import { logDelete, logExport, logList } from "../src/actions/logs.js";
import { makeCtx } from "../src/core/ctx.js";
import { transfer } from "../src/bank/ledger.js";
import { newGuildId, testDb } from "./helpers.js";

const U = "111111111111111111";
const V = "222222222222222222";
const BOT = "999999999999999999";

let db: Awaited<ReturnType<typeof testDb>>["db"];
beforeAll(async () => {
  db = (await testDb()).db;
});

const ctxFor = (guildId: string) => makeCtx({ db, client: { user: { id: BOT } } as never, guildId, actorId: V, source: "dashboard", locale: "de" });

describe("Nutzerdaten", () => {
  it("Transkript: Beiträge des Nutzers werden entfernt, andere bleiben", () => {
    const out = redactTranscript([{ authorId: U, authorName: "x", content: "geheim" }, { authorId: V, authorName: "y", content: "ok" }], U);
    expect(out[0]).toMatchObject({ authorName: "Gelöschter Nutzer", content: "" });
    expect(out[1]).toMatchObject({ content: "ok" });
  });

  it("Löschen anonymisiert Bank, entfernt Ereignisse und lässt Summen stimmen", async () => {
    const g = newGuildId();
    const ctx = ctxFor(g);
    await transfer(db, { guildId: g, from: U, to: V, amount: 100n, key: `k-${g}`, startBalance: 1000n, cooldownSeconds: 0 });
    await db.insert(memberEvents).values({ guildId: g, userId: U, type: "nick_change", oldValue: { a: 1 } as never, newValue: { b: 2 } as never });
    await db.insert(moderationActions).values({ guildId: g, targetUserId: U, moderatorUserId: V, type: "warn", reason: "privat", source: "command" });
    await db.insert(auditLog).values({ guildId: g, actorType: "user", actorId: V, eventType: "moderation.warn", targetType: "user", targetId: U, payload: { reason: "privat" } as never });
    const [cat] = await db.insert(ticketCategories).values({ guildId: g, name: "Test" }).returning();
    const [tk] = await db.insert(tickets).values({ guildId: g, categoryId: cat!.id, openerUserId: V, subject: "x" }).returning();
    await db.insert(ticketTranscripts).values({ ticketId: tk!.id, guildId: g, content: [{ authorId: U, authorName: "u", content: "meine Adresse" }, { authorId: V, authorName: "v", content: "hallo" }] as never });

    const found = await execute(userdataSearch, ctx, { userId: U });
    expect(found.counts.member_events).toBe(1);
    expect(found.counts.bank_ledger).toBeGreaterThan(0);
    const exp = JSON.parse((await execute(userdataExport, ctx, { userId: U })).json);
    expect(exp.memberEvents).toHaveLength(1);

    const sumBefore = (await db.select().from(bankLedger).where(eq(bankLedger.guildId, g))).reduce((s, r) => s + r.delta, 0n);
    const r = await execute(userdataDelete, ctx, { userId: U });
    expect(r.pseudonym).toMatch(/^deleted-/);

    expect((await execute(userdataSearch, ctx, { userId: U })).counts).toMatchObject({ audit: 0, member_events: 0, moderation: 0, bank_accounts: 0, bank_ledger: 0, transcripts: 0 });
    const ledger = await db.select().from(bankLedger).where(eq(bankLedger.guildId, g));
    expect(ledger.some((l) => l.accountUserId === U || l.refId === U)).toBe(false);
    expect(ledger.reduce((s, x) => s + x.delta, 0n)).toBe(sumBefore);
    const [acc] = await db.select().from(bankAccounts).where(eq(bankAccounts.userId, r.pseudonym));
    expect(acc).toBeTruthy();
    const [tr] = await db.select().from(ticketTranscripts).where(eq(ticketTranscripts.ticketId, tk!.id));
    expect(JSON.stringify(tr!.content)).not.toContain("meine Adresse");
    expect(JSON.stringify(tr!.content)).toContain("hallo");
    // Nirgends in den Bank-Tabellen darf die echte ID übrig sein (auch nicht im Idempotenzschlüssel).
    const big = (_: string, v: unknown) => (typeof v === "bigint" ? v.toString() : v);
    expect(JSON.stringify(await db.select().from(bankLedger).where(eq(bankLedger.guildId, g)), big)).not.toContain(U);
    expect(JSON.stringify(await db.select().from(bankAccounts).where(eq(bankAccounts.guildId, g)), big)).not.toContain(U);
    const audit = await db.select().from(auditLog).where(eq(auditLog.guildId, g));
    expect(JSON.stringify(audit, (_, v) => (typeof v === "bigint" ? v.toString() : v))).not.toContain(U);
    expect(audit.some((a) => a.eventType === "userdata.deleted" && a.targetId === r.pseudonym)).toBe(true);
  });

  it("Log: Filter, Export und manuelles Löschen", async () => {
    const g = newGuildId();
    const ctx = ctxFor(g);
    for (let i = 0; i < 12; i++) await db.insert(auditLog).values({ guildId: g, actorType: "user", actorId: V, eventType: i % 2 ? "bank.daily" : "moderation.warn", payload: {} as never });
    const all = await execute(logList, ctx, {});
    expect(all.total).toBe(12);
    expect(all.pages).toBe(2);
    expect((await execute(logList, ctx, { eventPrefix: "bank" })).total).toBe(6);
    expect(JSON.parse((await execute(logExport, ctx, {})).json).length).toBeGreaterThanOrEqual(12);
    expect((await execute(logDelete, ctx, { olderThanDays: 1, dryRun: true })).count).toBe(0);
    const del = await execute(logDelete, ctx, { olderThanDays: 0 });
    expect(del.count).toBeGreaterThanOrEqual(12);
    const left = await execute(logList, ctx, {});
    expect(left.rows.every((x) => x.eventType !== "bank.daily")).toBe(true);
  });
});

import { execute } from "../src/core/action.js";
