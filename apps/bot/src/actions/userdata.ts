import { randomBytes } from "node:crypto";
import { and, count, eq, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  auditLog,
  automodOffenses,
  bankAccounts,
  bankLedger,
  gameRounds,
  memberEvents,
  moderationActions,
  musicPlaylistTracks,
  musicPlaylists,
  tickets,
  ticketTranscripts
} from "@zdc/db";
import { ActionError, defineAction } from "../core/action.js";
import { writeAudit } from "../core/audit.js";
import type { Ctx } from "../core/ctx.js";
import { ID_PATTERN } from "../core/guild-utils.js";

const userId = z.string().regex(ID_PATTERN);

interface TranscriptMessage {
  authorId?: string;
  authorName?: string;
  content?: string;
  attachments?: string[];
  [k: string]: unknown;
}

export const DELETED_NAME = "Gelöschter Nutzer";

/** Entfernt Beiträge eines Nutzers aus einem Transkript (Inhalt und Name), die Reihenfolge der Nachrichten bleibt. */
export function redactTranscript(messages: TranscriptMessage[], userIdToRedact: string): TranscriptMessage[] {
  return messages.map((m) => (m.authorId === userIdToRedact ? { ...m, authorId: "deleted", authorName: DELETED_NAME, content: "", attachments: [] } : m));
}

async function ownTranscripts(ctx: Pick<Ctx, "db" | "guildId">, uid: string) {
  return ctx.db.select({ ticketId: ticketTranscripts.ticketId, content: ticketTranscripts.content, opener: tickets.openerUserId }).from(ticketTranscripts).innerJoin(tickets, eq(tickets.id, ticketTranscripts.ticketId)).where(eq(ticketTranscripts.guildId, ctx.guildId));
}

async function counts(ctx: Pick<Ctx, "db" | "guildId">, uid: string) {
  const g = ctx.guildId;
  const n = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
  const transcripts = (await ownTranscripts(ctx, uid)).filter((t) => t.opener === uid || (Array.isArray(t.content) && (t.content as TranscriptMessage[]).some((m) => m.authorId === uid))).length;
  return {
    audit: await n(ctx.db.select({ n: count() }).from(auditLog).where(and(eq(auditLog.guildId, g), or(eq(auditLog.actorId, uid), eq(auditLog.targetId, uid))))),
    member_events: await n(ctx.db.select({ n: count() }).from(memberEvents).where(and(eq(memberEvents.guildId, g), or(eq(memberEvents.userId, uid), eq(memberEvents.actorUserId, uid))))),
    moderation: await n(ctx.db.select({ n: count() }).from(moderationActions).where(and(eq(moderationActions.guildId, g), or(eq(moderationActions.targetUserId, uid), eq(moderationActions.moderatorUserId, uid))))),
    bank_accounts: await n(ctx.db.select({ n: count() }).from(bankAccounts).where(and(eq(bankAccounts.guildId, g), eq(bankAccounts.userId, uid)))),
    bank_ledger: await n(ctx.db.select({ n: count() }).from(bankLedger).where(and(eq(bankLedger.guildId, g), or(eq(bankLedger.accountUserId, uid), eq(bankLedger.refId, uid))))),
    game_rounds: await n(ctx.db.select({ n: count() }).from(gameRounds).where(and(eq(gameRounds.guildId, g), eq(gameRounds.userId, uid)))),
    tickets: await n(ctx.db.select({ n: count() }).from(tickets).where(and(eq(tickets.guildId, g), or(eq(tickets.openerUserId, uid), eq(tickets.assigneeUserId, uid))))),
    transcripts,
    playlists: await n(ctx.db.select({ n: count() }).from(musicPlaylists).where(and(eq(musicPlaylists.guildId, g), eq(musicPlaylists.ownerUserId, uid)))),
    automod: await n(ctx.db.select({ n: count() }).from(automodOffenses).where(and(eq(automodOffenses.guildId, g), eq(automodOffenses.userId, uid))))
  };
}

const guard = (ctx: Ctx, uid: string) => {
  if (uid === ctx.client.user?.id) throw new ActionError("data.bot_user");
};

export const userdataSearch = defineAction({
  name: "userdata.search",
  rights: "admin",
  input: z.object({ userId }),
  command: "/nutzerdaten suchen",
  dashboard: "offen",
  async run(ctx, input) {
    guard(ctx, input.userId);
    return { counts: await counts(ctx, input.userId) };
  }
});

export const userdataExport = defineAction({
  name: "userdata.export",
  rights: "admin",
  input: z.object({ userId }),
  command: "/nutzerdaten exportieren",
  dashboard: "offen",
  async run(ctx, input) {
    guard(ctx, input.userId);
    const uid = input.userId;
    const g = ctx.guildId;
    const data = {
      userId: uid,
      guildId: g,
      exportedAt: new Date().toISOString(),
      audit: await ctx.db.select().from(auditLog).where(and(eq(auditLog.guildId, g), or(eq(auditLog.actorId, uid), eq(auditLog.targetId, uid)))),
      memberEvents: await ctx.db.select().from(memberEvents).where(and(eq(memberEvents.guildId, g), or(eq(memberEvents.userId, uid), eq(memberEvents.actorUserId, uid)))),
      moderation: await ctx.db.select().from(moderationActions).where(and(eq(moderationActions.guildId, g), or(eq(moderationActions.targetUserId, uid), eq(moderationActions.moderatorUserId, uid)))),
      bankAccounts: await ctx.db.select().from(bankAccounts).where(and(eq(bankAccounts.guildId, g), eq(bankAccounts.userId, uid))),
      bankLedger: await ctx.db.select().from(bankLedger).where(and(eq(bankLedger.guildId, g), eq(bankLedger.accountUserId, uid))),
      gameRounds: await ctx.db.select().from(gameRounds).where(and(eq(gameRounds.guildId, g), eq(gameRounds.userId, uid))),
      tickets: await ctx.db.select().from(tickets).where(and(eq(tickets.guildId, g), or(eq(tickets.openerUserId, uid), eq(tickets.assigneeUserId, uid)))),
      transcripts: (await ownTranscripts(ctx, uid)).filter((t) => t.opener === uid || (Array.isArray(t.content) && (t.content as TranscriptMessage[]).some((m) => m.authorId === uid))),
      playlists: await ctx.db.select().from(musicPlaylists).where(and(eq(musicPlaylists.guildId, g), eq(musicPlaylists.ownerUserId, uid))),
      automodOffenses: await ctx.db.select().from(automodOffenses).where(and(eq(automodOffenses.guildId, g), eq(automodOffenses.userId, uid)))
    };
    await writeAudit(ctx.db, ctx.client, { guildId: g, actorType: ctx.source === "dashboard" ? "dashboard" : "user", actorId: ctx.actorId, source: ctx.source === "dashboard" ? "dashboard" : "command", eventType: "userdata.exported", targetType: "user", targetId: uid });
    return { json: JSON.stringify(data, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2) };
  }
});

/**
 * Löscht bzw. anonymisiert die Daten eines Nutzers auf diesem Server in einer Transaktion.
 * Bank-Buchungen bleiben mit Pseudonym erhalten, damit die Summen stimmen (CONCEPT.md, Abschnitt 11).
 * Der Audit-Eintrag danach enthält nur das Pseudonym und Anzahlen, keine personenbezogenen Details.
 */
export const userdataDelete = defineAction({
  name: "userdata.delete",
  rights: "admin",
  input: z.object({ userId }),
  command: "/nutzerdaten loeschen",
  dashboard: "offen",
  async run(ctx, input) {
    guard(ctx, input.userId);
    const uid = input.userId;
    const g = ctx.guildId;
    const pseudonym = `deleted-${randomBytes(6).toString("hex")}`;
    const before = await counts(ctx, uid);
    await ctx.db.transaction(async (tx) => {
      // Bank: Konto und Buchungen auf das Pseudonym umstellen. Verweise in der Gegenbuchung (refId) ebenfalls.
      await tx.update(bankAccounts).set({ userId: pseudonym }).where(and(eq(bankAccounts.guildId, g), eq(bankAccounts.userId, uid)));
      await tx.update(bankLedger).set({ accountUserId: pseudonym }).where(and(eq(bankLedger.guildId, g), eq(bankLedger.accountUserId, uid)));
      await tx.update(bankLedger).set({ refId: pseudonym }).where(and(eq(bankLedger.guildId, g), eq(bankLedger.refId, uid)));
      // Der Startbuchungs-Schlüssel „start:<server>:<nutzer>“ enthält die Nutzer-ID. Das Pseudonym ist eindeutig, der Unique-Index bleibt gültig.
      await tx.update(bankLedger).set({ idempotencyKey: sql`replace(${bankLedger.idempotencyKey}, ${uid}, ${pseudonym})` }).where(and(eq(bankLedger.guildId, g), sql`${bankLedger.idempotencyKey} like ${"%" + uid + "%"}`));
      await tx.update(gameRounds).set({ userId: pseudonym, state: sql`'{}'::jsonb` }).where(and(eq(gameRounds.guildId, g), eq(gameRounds.userId, uid)));
      // Mitglieds-Ereignisse und Moderation: Einträge über den Nutzer löschen, Einträge als Ausführender anonymisieren.
      await tx.delete(memberEvents).where(and(eq(memberEvents.guildId, g), eq(memberEvents.userId, uid)));
      await tx.update(memberEvents).set({ actorUserId: pseudonym }).where(and(eq(memberEvents.guildId, g), eq(memberEvents.actorUserId, uid)));
      await tx.delete(moderationActions).where(and(eq(moderationActions.guildId, g), eq(moderationActions.targetUserId, uid)));
      await tx.update(moderationActions).set({ moderatorUserId: pseudonym }).where(and(eq(moderationActions.guildId, g), eq(moderationActions.moderatorUserId, uid)));
      await tx.delete(automodOffenses).where(and(eq(automodOffenses.guildId, g), eq(automodOffenses.userId, uid)));
      // Audit-Log: Ereignisart bleibt, Personenbezug und Freitext (payload) entfallen.
      await tx.update(auditLog).set({ actorId: pseudonym, payload: sql`'{}'::jsonb` }).where(and(eq(auditLog.guildId, g), eq(auditLog.actorId, uid)));
      await tx.update(auditLog).set({ targetId: pseudonym, payload: sql`'{}'::jsonb` }).where(and(eq(auditLog.guildId, g), eq(auditLog.targetId, uid)));
      // Tickets: Transkripte der eigenen Tickets leeren, in fremden Transkripten nur die Beiträge entfernen.
      for (const tr of await tx.select({ ticketId: ticketTranscripts.ticketId, content: ticketTranscripts.content, opener: tickets.openerUserId }).from(ticketTranscripts).innerJoin(tickets, eq(tickets.id, ticketTranscripts.ticketId)).where(eq(ticketTranscripts.guildId, g))) {
        if (tr.opener === uid) await tx.update(ticketTranscripts).set({ content: [] as never }).where(eq(ticketTranscripts.ticketId, tr.ticketId));
        else if (Array.isArray(tr.content) && (tr.content as TranscriptMessage[]).some((m) => m.authorId === uid)) await tx.update(ticketTranscripts).set({ content: redactTranscript(tr.content as TranscriptMessage[], uid) as never }).where(eq(ticketTranscripts.ticketId, tr.ticketId));
      }
      await tx.update(tickets).set({ openerUserId: pseudonym, subject: null }).where(and(eq(tickets.guildId, g), eq(tickets.openerUserId, uid)));
      await tx.update(tickets).set({ assigneeUserId: pseudonym }).where(and(eq(tickets.guildId, g), eq(tickets.assigneeUserId, uid)));
      // Persönliche Playlists löschen.
      const lists = await tx.select({ id: musicPlaylists.id }).from(musicPlaylists).where(and(eq(musicPlaylists.guildId, g), eq(musicPlaylists.ownerUserId, uid), eq(musicPlaylists.scope, "user")));
      for (const l of lists) await tx.delete(musicPlaylistTracks).where(eq(musicPlaylistTracks.playlistId, l.id));
      for (const l of lists) await tx.delete(musicPlaylists).where(eq(musicPlaylists.id, l.id));
    });
    await writeAudit(ctx.db, ctx.client, { guildId: g, actorType: ctx.source === "dashboard" ? "dashboard" : "user", actorId: ctx.actorId, source: ctx.source === "dashboard" ? "dashboard" : "command", eventType: "userdata.deleted", targetType: "pseudonym", targetId: pseudonym, payload: { counts: before } });
    return { pseudonym, counts: before };
  }
});
