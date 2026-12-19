import { and, count, eq, gte } from "drizzle-orm";
import { Events, type GuildMember, type Message } from "discord.js";
import { automodOffenses, autoRoles } from "@zdc/db";
import { normalizeLocale, type MessageKey } from "@zdc/shared";
import type { App } from "../app.js";
import { type Rule, type AutomodType, emojiKey, loadRules } from "../actions/automod.js";
import { modBan, modKick, modTimeout, modWarn } from "../actions/moderation.js";
import { execute } from "../core/action.js";
import { makeCtx, type Ctx } from "../core/ctx.js";
import { isAdminMember } from "../core/rights.js";
import { getLocale, getSetting } from "../core/settings-store.js";

/** Verstöße zählen innerhalb dieses Fensters für die Stufen. */
export const OFFENSE_WINDOW_MS = 24 * 3600 * 1000;

const URL_RE = /\b(?:https?:\/\/|www\.)([^\s/?#<>]+)/gi;

export interface MessageFacts {
  content: string;
  mentions: number;
}

/** Reine Prüfung ohne Discord: Verstößt die Nachricht gegen die Regel? (spam wird separat über den Zähler geprüft.) */
export function violates(rule: Pick<Rule, "type" | "config">, msg: MessageFacts): boolean {
  switch (rule.type) {
    case "links": {
      const hosts = [...msg.content.matchAll(URL_RE)].map((m) => m[1]!.toLowerCase().replace(/^www\./, ""));
      return hosts.some((h) => !rule.config.list.some((allowed) => h === allowed || h.endsWith(`.${allowed}`)));
    }
    case "words": {
      const text = msg.content.toLowerCase();
      return rule.config.list.some((w) => w && new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "u").test(text));
    }
    case "mentions":
      return msg.mentions >= rule.config.limit;
    default:
      return false;
  }
}

/** Welche Stufe gilt bei dieser Anzahl Verstöße? Die höchste Stufe, deren `after` erreicht ist. */
export function pickStep(rule: Pick<Rule, "config">, offenseCount: number) {
  return [...rule.config.steps].filter((s) => s.after <= offenseCount).sort((a, b) => b.after - a.after)[0] ?? null;
}

/** Zähler für Spam und Raid: Zeitstempel pro Schlüssel, nur im Speicher. */
export class SlidingCounter {
  private hits = new Map<string, number[]>();
  hit(key: string, windowMs: number, now = Date.now()): number {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < windowMs);
    list.push(now);
    this.hits.set(key, list);
    return list.length;
  }
  clear(key: string): void {
    this.hits.delete(key);
  }
}

async function punish(app: App, ctx: Ctx, rule: Rule, userId: string): Promise<void> {
  await app.db.insert(automodOffenses).values({ guildId: ctx.guildId, userId, ruleId: rule.id });
  const [row] = await app.db
    .select({ n: count() })
    .from(automodOffenses)
    .where(and(eq(automodOffenses.guildId, ctx.guildId), eq(automodOffenses.userId, userId), eq(automodOffenses.ruleId, rule.id), gte(automodOffenses.createdAt, new Date(Date.now() - OFFENSE_WINDOW_MS))));
  const step = pickStep(rule, row?.n ?? 1);
  if (!step) return;
  const reason = ctx.t("automod.reason", { type: ctx.t(`automod.type.${rule.type}` as MessageKey) });
  if (step.action === "warn") await execute(modWarn, ctx, { userId, reason });
  else if (step.action === "timeout") await execute(modTimeout, ctx, { userId, durationSeconds: step.seconds ?? 600, reason });
  else if (step.action === "kick") await execute(modKick, ctx, { userId, reason });
  else await execute(modBan, ctx, { userId, reason });
}

async function automodCtx(app: App, guildId: string): Promise<Ctx> {
  return makeCtx({ db: app.db, client: app.client, guildId, actorId: app.client.user!.id, source: "automod", locale: normalizeLocale(await getLocale(app.db, guildId)) });
}

export function registerAutomod(app: App): void {
  const { client } = app;
  const spam = new SlidingCounter();
  const joins = new SlidingCounter();
  const safe = (fn: () => Promise<void>) => fn().catch((err) => console.error("Auto-Mod-Fehler:", err));

  client.on(Events.MessageCreate, (message: Message) =>
    safe(async () => {
      if (!message.inGuild() || message.author.bot || message.webhookId || !message.member) return;
      if (!(await getSetting<boolean>(app.db, message.guildId, "automod.enabled"))) return;
      const rules = (await loadRules(app.db, message.guildId)).filter((r) => r.enabled);
      if (rules.length === 0) return;
      if (await isAdminMember(app.db, message.guild, message.member)) return;
      const facts: MessageFacts = { content: message.content, mentions: message.mentions.users.size + message.mentions.roles.size };
      for (const rule of rules) {
        if (rule.type === "raid") continue;
        const hit = rule.type === "spam" ? spam.hit(`${message.guildId}:${message.author.id}`, rule.config.seconds * 1000) > rule.config.limit : violates(rule, facts);
        if (!hit) continue;
        if (rule.type === "spam") spam.clear(`${message.guildId}:${message.author.id}`);
        await message.delete().catch(() => undefined);
        await punish(app, await automodCtx(app, message.guildId), rule, message.author.id);
        return; // Pro Nachricht höchstens eine Regel, sonst gäbe es doppelte Strafen.
      }
    })
  );

  client.on(Events.GuildMemberAdd, (member: GuildMember) =>
    safe(async () => {
      if (!(await getSetting<boolean>(app.db, member.guild.id, "automod.enabled"))) return;
      const raid = (await loadRules(app.db, member.guild.id)).find((r) => r.type === "raid" && r.enabled);
      if (!raid) return;
      const n = joins.hit(member.guild.id, raid.config.seconds * 1000);
      if (n >= raid.config.limit && !member.user.bot) await punish(app, await automodCtx(app, member.guild.id), raid, member.id);
    })
  );
}

/** Beitritts- und Reaktionsrollen. */
export function registerAutoRoles(app: App): void {
  const { client } = app;
  const safe = (fn: () => Promise<void>) => fn().catch((err) => console.error("Auto-Rollen-Fehler:", err));

  client.on(Events.GuildMemberAdd, (member) =>
    safe(async () => {
      if (member.user.bot || !(await getSetting<boolean>(app.db, member.guild.id, "autoroles.enabled"))) return;
      const rows = await app.db.select().from(autoRoles).where(and(eq(autoRoles.guildId, member.guild.id), eq(autoRoles.trigger, "join")));
      for (const r of rows) await member.roles.add(r.roleId, "zd-c bot: Auto-Rolle").catch(() => undefined);
    })
  );

  const reaction = (add: boolean) => (r: import("discord.js").MessageReaction | import("discord.js").PartialMessageReaction, user: import("discord.js").User | import("discord.js").PartialUser) =>
    safe(async () => {
      if (user.bot || !r.message.guildId) return;
      if (!(await getSetting<boolean>(app.db, r.message.guildId, "autoroles.enabled"))) return;
      const key = emojiKey(r.emoji.id ?? r.emoji.name ?? "");
      const rows = await app.db.select().from(autoRoles).where(and(eq(autoRoles.guildId, r.message.guildId), eq(autoRoles.trigger, "reaction"), eq(autoRoles.messageId, r.message.id)));
      const hit = rows.filter((x) => x.emoji === key);
      if (hit.length === 0) return;
      const guild = client.guilds.cache.get(r.message.guildId);
      const member = await guild?.members.fetch(user.id).catch(() => null);
      if (!member) return;
      for (const x of hit) await (add ? member.roles.add(x.roleId, "zd-c bot: Reaktions-Rolle") : member.roles.remove(x.roleId, "zd-c bot: Reaktions-Rolle")).catch(() => undefined);
    });
  client.on(Events.MessageReactionAdd, reaction(true));
  client.on(Events.MessageReactionRemove, reaction(false));
}

export type { AutomodType };
