import { and, count, desc, eq, gte, ilike, lt, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import { auditLog } from "@zdc/db";
import { defineAction } from "../core/action.js";
import { writeAudit } from "../core/audit.js";
import type { Ctx } from "../core/ctx.js";
import { ID_PATTERN } from "../core/guild-utils.js";

const PAGE_SIZE = 10;
const EXPORT_MAX = 10_000;

const filterShape = {
  eventPrefix: z.string().trim().max(60).optional(),
  userId: z.string().regex(ID_PATTERN).optional(),
  sinceDays: z.number().int().min(1).max(3650).optional()
};
const filterSchema = z.object(filterShape);
export type LogFilter = z.infer<typeof filterSchema>;

function where(ctx: Pick<Ctx, "guildId">, f: LogFilter): SQL {
  const parts: (SQL | undefined)[] = [eq(auditLog.guildId, ctx.guildId)];
  if (f.eventPrefix) parts.push(ilike(auditLog.eventType, `${f.eventPrefix.replace(/[%_\\]/g, "\\$&")}%`));
  if (f.userId) parts.push(or(eq(auditLog.actorId, f.userId), eq(auditLog.targetId, f.userId)));
  if (f.sinceDays) parts.push(gte(auditLog.createdAt, new Date(Date.now() - f.sinceDays * 86400_000)));
  return and(...parts)!;
}

export const logList = defineAction({
  name: "log.list",
  rights: "admin",
  input: z.object({ ...filterShape, page: z.number().int().min(1).default(1) }),
  command: "/log anzeigen",
  dashboard: "offen",
  async run(ctx, input) {
    const w = where(ctx, input);
    const [total] = await ctx.db.select({ n: count() }).from(auditLog).where(w);
    const pages = Math.max(1, Math.ceil((total?.n ?? 0) / PAGE_SIZE));
    const page = Math.min(input.page, pages);
    const rows = await ctx.db.select().from(auditLog).where(w).orderBy(desc(auditLog.id)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE);
    return { rows, page, pages, total: total?.n ?? 0 };
  }
});

export const logExport = defineAction({
  name: "log.export",
  rights: "admin",
  input: filterSchema,
  command: "/log exportieren",
  dashboard: "offen",
  async run(ctx, input) {
    const rows = await ctx.db.select().from(auditLog).where(where(ctx, input)).orderBy(desc(auditLog.id)).limit(EXPORT_MAX);
    await writeAudit(ctx.db, ctx.client, { guildId: ctx.guildId, actorType: ctx.source === "dashboard" ? "dashboard" : "user", actorId: ctx.actorId, source: ctx.source === "dashboard" ? "dashboard" : "command", eventType: "log.exported", payload: { count: rows.length } });
    // BigInt lässt sich nicht direkt als JSON ausgeben.
    return { count: rows.length, json: JSON.stringify(rows, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2) };
  }
});

/** Löschen nur manuell (kein automatisches Löschen). olderThanDays=0 löscht alle Einträge dieses Servers. */
export const logDelete = defineAction({
  name: "log.delete",
  rights: "admin",
  input: z.object({ olderThanDays: z.number().int().min(0).max(3650), dryRun: z.boolean().default(false) }),
  command: "/log loeschen",
  dashboard: "offen",
  async run(ctx, input) {
    const w = input.olderThanDays === 0 ? eq(auditLog.guildId, ctx.guildId) : and(eq(auditLog.guildId, ctx.guildId), lt(auditLog.createdAt, new Date(Date.now() - input.olderThanDays * 86400_000)))!;
    if (input.dryRun) {
      const [n] = await ctx.db.select({ n: count() }).from(auditLog).where(w);
      return { count: n?.n ?? 0 };
    }
    const gone = await ctx.db.delete(auditLog).where(w).returning({ id: auditLog.id });
    await writeAudit(ctx.db, ctx.client, { guildId: ctx.guildId, actorType: ctx.source === "dashboard" ? "dashboard" : "user", actorId: ctx.actorId, source: ctx.source === "dashboard" ? "dashboard" : "command", eventType: "log.deleted", payload: { count: gone.length, olderThanDays: input.olderThanDays } });
    return { count: gone.length };
  }
});
