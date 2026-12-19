import { and, asc, count, desc, eq } from "drizzle-orm";
import { ActionRowBuilder, AttachmentBuilder, ChannelType, EmbedBuilder, StringSelectMenuBuilder, PermissionFlagsBits, type Guild, type GuildMember, type TextChannel } from "discord.js";
import { z } from "zod";
import { ticketCategories, tickets, ticketTranscripts } from "@zdc/db";
import { SETTING_DASHBOARD_ROLE_ID } from "@zdc/shared";
import { ActionError, defineAction } from "../core/action.js";
import { writeAudit } from "../core/audit.js";
import type { Ctx } from "../core/ctx.js";
import { ID_PATTERN, fetchMember, guildOf } from "../core/guild-utils.js";
import { isAdminMember } from "../core/rights.js";
import { getSetting } from "../core/settings-store.js";

type Ticket = typeof tickets.$inferSelect;
type Category = typeof ticketCategories.$inferSelect;

export const TICKET_PRIORITIES = ["low", "normal", "high"] as const;
const MAX_TRANSCRIPT_MESSAGES = 2000;

async function loadTicket(ctx: Ctx, ticketId: number): Promise<{ ticket: Ticket; category: Category }> {
  const [ticket] = await ctx.db.select().from(tickets).where(and(eq(tickets.id, ticketId), eq(tickets.guildId, ctx.guildId)));
  if (!ticket) throw new ActionError("ticket.not_found");
  const [category] = await ctx.db.select().from(ticketCategories).where(eq(ticketCategories.id, ticket.categoryId));
  if (!category) throw new ActionError("ticket.not_found");
  return { ticket, category };
}

/** Finde das Ticket zu einem Kanal (für Befehle, die im Ticket-Kanal laufen). */
export async function ticketIdForChannel(ctx: Ctx, channelId: string): Promise<number | null> {
  const [row] = await ctx.db.select({ id: tickets.id }).from(tickets).where(and(eq(tickets.guildId, ctx.guildId), eq(tickets.channelId, channelId), eq(tickets.status, "open")));
  return row?.id ?? null;
}

/** Support darf: Verwaltung, Mitglieder der Support-Rolle der Kategorie. Dashboard und System dürfen immer. */
async function isSupport(ctx: Ctx, guild: Guild, category: Category): Promise<boolean> {
  if (ctx.source === "system") return true;
  const member = await fetchMember(guild, ctx.actorId);
  if (!member) return false;
  if (await isAdminMember(ctx.db, guild, member)) return true;
  return !!category.supportRoleId && member.roles.cache.has(category.supportRoleId);
}

async function assertSupport(ctx: Ctx, guild: Guild, category: Category): Promise<void> {
  if (!(await isSupport(ctx, guild, category))) throw new ActionError("ticket.no_access");
}

export const ticketCategoryAdd = defineAction({
  name: "ticket.category_add",
  rights: "admin",
  input: z.object({ name: z.string().trim().min(1).max(60), supportRoleId: z.string().regex(ID_PATTERN).optional() }),
  command: "/ticket kategorie-anlegen",
  dashboard: "offen",
  async run(ctx, input) {
    const exists = await ctx.db.select({ id: ticketCategories.id }).from(ticketCategories).where(and(eq(ticketCategories.guildId, ctx.guildId), eq(ticketCategories.name, input.name)));
    if (exists.length) throw new ActionError("ticket.category_exists", { name: input.name });
    const [row] = await ctx.db.insert(ticketCategories).values({ guildId: ctx.guildId, name: input.name, supportRoleId: input.supportRoleId ?? null }).returning();
    await writeAudit(ctx.db, ctx.client, { guildId: ctx.guildId, actorType: "user", actorId: ctx.actorId, source: ctx.source === "dashboard" ? "dashboard" : "command", eventType: "ticket.category_added", targetType: "ticket_category", targetId: String(row!.id), payload: { name: input.name, supportRoleId: input.supportRoleId ?? null }, group: "tickets" });
    return { id: row!.id, name: input.name };
  }
});

export const ticketCategoryRemove = defineAction({
  name: "ticket.category_remove",
  rights: "admin",
  input: z.object({ name: z.string().trim().min(1).max(60) }),
  command: "/ticket kategorie-entfernen",
  dashboard: "offen",
  async run(ctx, input) {
    const [cat] = await ctx.db.select().from(ticketCategories).where(and(eq(ticketCategories.guildId, ctx.guildId), eq(ticketCategories.name, input.name)));
    if (!cat) throw new ActionError("ticket.category_not_found");
    if (cat.systemKind) throw new ActionError("ticket.category_system", { name: cat.name });
    const [open] = await ctx.db.select({ n: count() }).from(tickets).where(and(eq(tickets.categoryId, cat.id), eq(tickets.status, "open")));
    if ((open?.n ?? 0) > 0) throw new ActionError("ticket.category_has_open", { name: cat.name });
    await ctx.db.delete(ticketCategories).where(eq(ticketCategories.id, cat.id));
    await writeAudit(ctx.db, ctx.client, { guildId: ctx.guildId, actorType: "user", actorId: ctx.actorId, source: ctx.source === "dashboard" ? "dashboard" : "command", eventType: "ticket.category_removed", targetType: "ticket_category", targetId: String(cat.id), payload: { name: cat.name }, group: "tickets" });
    return { name: cat.name };
  }
});

export async function listCategories(ctx: Ctx): Promise<Category[]> {
  return ctx.db.select().from(ticketCategories).where(eq(ticketCategories.guildId, ctx.guildId)).orderBy(asc(ticketCategories.id));
}

export const ticketCategoryList = defineAction({
  name: "ticket.category_list",
  rights: "admin",
  input: z.object({}),
  command: "/ticket kategorien",
  dashboard: "offen",
  async run(ctx) {
    return { categories: await listCategories(ctx) };
  }
});

export const ticketOpen = defineAction({
  name: "ticket.open",
  rights: "public",
  input: z.object({ categoryId: z.number().int(), subject: z.string().trim().max(200).optional() }),
  command: "/ticket oeffnen",
  dashboard: "offen",
  async run(ctx, input) {
    const guild = guildOf(ctx);
    const [category] = await ctx.db.select().from(ticketCategories).where(and(eq(ticketCategories.id, input.categoryId), eq(ticketCategories.guildId, ctx.guildId)));
    if (!category) throw new ActionError("ticket.category_not_found");
    const max = (await getSetting<number>(ctx.db, ctx.guildId, "tickets.max_open_per_user")) ?? 3;
    const [open] = await ctx.db.select({ n: count() }).from(tickets).where(and(eq(tickets.guildId, ctx.guildId), eq(tickets.openerUserId, ctx.actorId), eq(tickets.status, "open")));
    if ((open?.n ?? 0) >= max) throw new ActionError("ticket.max_open", { max });

    const [row] = await ctx.db.insert(tickets).values({ guildId: ctx.guildId, categoryId: category.id, openerUserId: ctx.actorId, subject: input.subject ?? null }).returning();
    const ticket = row!;
    try {
      const adminRoleId = await getSetting<string | null>(ctx.db, ctx.guildId, SETTING_DASHBOARD_ROLE_ID);
      const parentId = await getSetting<string | null>(ctx.db, ctx.guildId, "tickets.parent_category");
      const parent = parentId ? guild.channels.cache.get(parentId) : null;
      const allow = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles];
      const overwrites = [
        { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: ctx.actorId, allow },
        { id: ctx.client.user!.id, allow: [...allow, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.EmbedLinks] }
      ];
      for (const roleId of [category.supportRoleId, adminRoleId]) if (roleId && guild.roles.cache.has(roleId)) overwrites.push({ id: roleId, allow });
      const channel = (await guild.channels.create({
        name: `ticket-${ticket.id}`,
        type: ChannelType.GuildText,
        parent: parent && parent.type === ChannelType.GuildCategory ? parent.id : undefined,
        permissionOverwrites: overwrites,
        topic: `Ticket #${ticket.id} · ${category.name} · ${ctx.actorId}`,
        reason: `zd-c bot: Ticket #${ticket.id}`
      })) as TextChannel;
      await ctx.db.update(tickets).set({ channelId: channel.id }).where(eq(tickets.id, ticket.id));
      await writeAudit(ctx.db, ctx.client, { guildId: ctx.guildId, actorType: "user", actorId: ctx.actorId, source: ctx.source === "dashboard" ? "dashboard" : "command", eventType: "ticket.opened", targetType: "ticket", targetId: String(ticket.id), payload: { category: category.name, subject: input.subject ?? null }, group: "tickets" });
      return { ticketId: ticket.id, channelId: channel.id, categoryName: category.name, supportRoleId: category.supportRoleId };
    } catch (err) {
      await ctx.db.delete(tickets).where(eq(tickets.id, ticket.id));
      throw err instanceof ActionError ? err : new ActionError("ticket.create_failed");
    }
  }
});

export const ticketClaim = defineAction({
  name: "ticket.claim",
  rights: "public",
  input: z.object({ ticketId: z.number().int() }),
  command: "/ticket uebernehmen",
  dashboard: "offen",
  async run(ctx, input) {
    const guild = guildOf(ctx);
    const { ticket, category } = await loadTicket(ctx, input.ticketId);
    if (ticket.status !== "open") throw new ActionError("ticket.closed_already");
    await assertSupport(ctx, guild, category);
    await ctx.db.update(tickets).set({ assigneeUserId: ctx.actorId }).where(eq(tickets.id, ticket.id));
    await writeAudit(ctx.db, ctx.client, { guildId: ctx.guildId, actorType: "user", actorId: ctx.actorId, source: ctx.source === "dashboard" ? "dashboard" : "command", eventType: "ticket.claimed", targetType: "ticket", targetId: String(ticket.id), group: "tickets" });
    return { ticketId: ticket.id, channelId: ticket.channelId };
  }
});

export const ticketPriority = defineAction({
  name: "ticket.priority",
  rights: "public",
  input: z.object({ ticketId: z.number().int(), priority: z.enum(TICKET_PRIORITIES) }),
  command: "/ticket prioritaet",
  dashboard: "offen",
  async run(ctx, input) {
    const guild = guildOf(ctx);
    const { ticket, category } = await loadTicket(ctx, input.ticketId);
    if (ticket.status !== "open") throw new ActionError("ticket.closed_already");
    await assertSupport(ctx, guild, category);
    await ctx.db.update(tickets).set({ priority: input.priority }).where(eq(tickets.id, ticket.id));
    await writeAudit(ctx.db, ctx.client, { guildId: ctx.guildId, actorType: "user", actorId: ctx.actorId, source: ctx.source === "dashboard" ? "dashboard" : "command", eventType: "ticket.priority", targetType: "ticket", targetId: String(ticket.id), payload: { priority: input.priority }, group: "tickets" });
    return { ticketId: ticket.id, priority: input.priority };
  }
});

export const ticketAddUser = defineAction({
  name: "ticket.add_user",
  rights: "public",
  input: z.object({ ticketId: z.number().int(), userId: z.string().regex(ID_PATTERN) }),
  command: "/ticket hinzufuegen",
  dashboard: "offen",
  async run(ctx, input) {
    const guild = guildOf(ctx);
    const { ticket, category } = await loadTicket(ctx, input.ticketId);
    if (ticket.status !== "open" || !ticket.channelId) throw new ActionError("ticket.closed_already");
    await assertSupport(ctx, guild, category);
    const member = await fetchMember(guild, input.userId);
    if (!member) throw new ActionError("mod.target_not_found");
    const channel = guild.channels.cache.get(ticket.channelId) as TextChannel | undefined;
    await channel?.permissionOverwrites.edit(member, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true });
    await writeAudit(ctx.db, ctx.client, { guildId: ctx.guildId, actorType: "user", actorId: ctx.actorId, source: ctx.source === "dashboard" ? "dashboard" : "command", eventType: "ticket.user_added", targetType: "ticket", targetId: String(ticket.id), payload: { userId: input.userId }, group: "tickets" });
    return { ticketId: ticket.id, channelId: ticket.channelId };
  }
});

interface TranscriptMessage {
  id: string;
  authorId: string;
  authorName: string;
  at: string;
  content: string;
  attachments: string[];
}

async function collectTranscript(channel: TextChannel): Promise<TranscriptMessage[]> {
  const out: TranscriptMessage[] = [];
  let before: string | undefined;
  while (out.length < MAX_TRANSCRIPT_MESSAGES) {
    const batch = await channel.messages.fetch({ limit: 100, before });
    if (batch.size === 0) break;
    for (const m of batch.values()) {
      out.push({ id: m.id, authorId: m.author.id, authorName: m.author.username, at: m.createdAt.toISOString(), content: m.content, attachments: [...m.attachments.values()].map((a) => a.url) });
    }
    before = batch.last()!.id;
    if (batch.size < 100) break;
  }
  return out.reverse();
}

function transcriptText(rows: TranscriptMessage[]): string {
  return rows.map((m) => `[${m.at}] ${m.authorName} (${m.authorId}): ${m.content}${m.attachments.length ? ` ${m.attachments.join(" ")}` : ""}`).join("\n");
}

export const ticketClose = defineAction({
  name: "ticket.close",
  rights: "public",
  input: z.object({ ticketId: z.number().int() }),
  command: "/ticket schliessen",
  dashboard: "offen",
  async run(ctx, input) {
    const guild = guildOf(ctx);
    const { ticket, category } = await loadTicket(ctx, input.ticketId);
    if (ticket.status !== "open") throw new ActionError("ticket.closed_already");
    if (ticket.openerUserId !== ctx.actorId) await assertSupport(ctx, guild, category);
    // Zuerst schließen, damit ein zweiter Klick nichts doppelt tut.
    const closed = await ctx.db.update(tickets).set({ status: "closed", closedAt: new Date() }).where(and(eq(tickets.id, ticket.id), eq(tickets.status, "open"))).returning({ id: tickets.id });
    if (closed.length === 0) throw new ActionError("ticket.closed_already");
    const channel = ticket.channelId ? ((guild.channels.cache.get(ticket.channelId) ?? (await guild.channels.fetch(ticket.channelId).catch(() => null))) as TextChannel | null) : null;
    let rows: TranscriptMessage[] = [];
    if (channel) rows = await collectTranscript(channel).catch(() => []);
    await ctx.db.insert(ticketTranscripts).values({ ticketId: ticket.id, guildId: ctx.guildId, content: rows as never }).onConflictDoNothing();
    const logId = await getSetting<string | null>(ctx.db, ctx.guildId, "tickets.log_channel");
    if (logId) {
      const logChannel = await ctx.client.channels.fetch(logId).catch(() => null);
      if (logChannel && logChannel.isTextBased() && "send" in logChannel) {
        const file = new AttachmentBuilder(Buffer.from(transcriptText(rows) || "-", "utf8"), { name: `ticket-${ticket.id}.txt` });
        await logChannel.send({ content: ctx.t("ticket.transcript_title", { id: ticket.id }), files: [file] }).catch(() => undefined);
      }
    }
    await writeAudit(ctx.db, ctx.client, { guildId: ctx.guildId, actorType: "user", actorId: ctx.actorId, source: ctx.source === "dashboard" ? "dashboard" : "command", eventType: "ticket.closed", targetType: "ticket", targetId: String(ticket.id), payload: { messages: rows.length }, group: "tickets" });
    // Kanal verzögert löschen, damit die Antwort noch ankommt.
    if (channel) setTimeout(() => void channel.delete(`zd-c bot: Ticket #${ticket.id} geschlossen`).catch(() => undefined), 5000);
    return { ticketId: ticket.id, messages: rows.length };
  }
});

export const ticketList = defineAction({
  name: "ticket.list",
  rights: "admin",
  input: z.object({ status: z.enum(["open", "closed"]).default("open") }),
  command: "/ticket liste",
  dashboard: "offen",
  async run(ctx, input) {
    const rows = await ctx.db
      .select({ t: tickets, categoryName: ticketCategories.name })
      .from(tickets)
      .innerJoin(ticketCategories, eq(ticketCategories.id, tickets.categoryId))
      .where(and(eq(tickets.guildId, ctx.guildId), eq(tickets.status, input.status)))
      .orderBy(desc(tickets.id))
      .limit(25);
    return { status: input.status, rows: rows.map((r) => ({ ...r.t, categoryName: r.categoryName })) };
  }
});

export const ticketPanel = defineAction({
  name: "ticket.panel",
  rights: "admin",
  input: z.object({ channelId: z.string().regex(ID_PATTERN).optional() }),
  command: "/ticket panel",
  dashboard: "offen",
  async run(ctx, input) {
    const guild = guildOf(ctx);
    const channelId = input.channelId ?? (await getSetting<string | null>(ctx.db, ctx.guildId, "tickets.panel_channel"));
    const channel = channelId ? await guild.channels.fetch(channelId).catch(() => null) : null;
    if (!channel || !channel.isTextBased() || !("send" in channel)) throw new ActionError("ticket.panel_no_channel");
    const categories = (await listCategories(ctx)).slice(0, 25);
    if (categories.length === 0) throw new ActionError("ticket.panel_no_categories");
    const embed = new EmbedBuilder().setTitle(ctx.t("ticket.panel_title")).setDescription(ctx.t("ticket.panel_text")).setColor(0x5865f2);
    const menu = new StringSelectMenuBuilder()
      .setCustomId("tkt:open")
      .setPlaceholder(ctx.t("ticket.panel_placeholder"))
      .addOptions(categories.map((c) => ({ label: c.name.slice(0, 100), value: String(c.id) })));
    await channel.send({ embeds: [embed], components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)] });
    await writeAudit(ctx.db, ctx.client, { guildId: ctx.guildId, actorType: "user", actorId: ctx.actorId, source: ctx.source === "dashboard" ? "dashboard" : "command", eventType: "ticket.panel_posted", targetType: "channel", targetId: channel.id, group: "tickets" });
    return { channelId: channel.id };
  }
});

export type { GuildMember };
