import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { autoRoles, automodRules } from "@zdc/db";
import { ActionError, defineAction } from "../core/action.js";
import { writeAudit } from "../core/audit.js";
import type { Ctx } from "../core/ctx.js";
import { ID_PATTERN, guildOf } from "../core/guild-utils.js";

export const AUTOMOD_TYPES = ["spam", "links", "words", "mentions", "raid"] as const;
export type AutomodType = (typeof AUTOMOD_TYPES)[number];
export const STEP_ACTIONS = ["warn", "timeout", "kick", "ban"] as const;

export interface Step {
  after: number;
  action: (typeof STEP_ACTIONS)[number];
  seconds?: number;
}
export interface RuleConfig {
  limit: number;
  seconds: number;
  list: string[];
  steps: Step[];
}

const DEFAULT_STEPS: Step[] = [
  { after: 1, action: "warn" },
  { after: 3, action: "timeout", seconds: 600 },
  { after: 5, action: "kick" }
];

/** Standardwerte je Regeltyp. limit/seconds bedeuten je nach Typ: Nachrichten/Sekunden (spam), Erwähnungen (mentions), Beitritte/Sekunden (raid). */
export const DEFAULT_CONFIG: Record<AutomodType, RuleConfig> = {
  spam: { limit: 5, seconds: 5, list: [], steps: DEFAULT_STEPS },
  links: { limit: 1, seconds: 0, list: [], steps: DEFAULT_STEPS },
  words: { limit: 1, seconds: 0, list: [], steps: DEFAULT_STEPS },
  mentions: { limit: 5, seconds: 0, list: [], steps: DEFAULT_STEPS },
  raid: { limit: 8, seconds: 30, list: [], steps: [{ after: 1, action: "kick" }] }
};

export interface Rule {
  id: number;
  type: AutomodType;
  enabled: boolean;
  config: RuleConfig;
}

function toRule(row: typeof automodRules.$inferSelect): Rule {
  const type = row.type as AutomodType;
  return { id: row.id, type, enabled: row.enabled, config: { ...DEFAULT_CONFIG[type], ...(row.config as Partial<RuleConfig>) } };
}

/** Lädt alle Regeln. Fehlende Typen werden mit Standardwerten und aus (enabled=false) ergänzt, ohne sie zu speichern. */
export async function loadRules(db: Ctx["db"], guildId: string): Promise<Rule[]> {
  const rows = await db.select().from(automodRules).where(eq(automodRules.guildId, guildId)).orderBy(asc(automodRules.id));
  return rows.map(toRule);
}

async function getOrCreate(ctx: Ctx, type: AutomodType): Promise<Rule> {
  const [row] = await ctx.db.select().from(automodRules).where(and(eq(automodRules.guildId, ctx.guildId), eq(automodRules.type, type)));
  if (row) return toRule(row);
  const [created] = await ctx.db.insert(automodRules).values({ guildId: ctx.guildId, type, enabled: false, config: DEFAULT_CONFIG[type] as never }).returning();
  return toRule(created!);
}

async function save(ctx: Ctx, rule: Rule, event: string, payload: Record<string, unknown>): Promise<void> {
  await ctx.db.update(automodRules).set({ enabled: rule.enabled, config: rule.config as never }).where(eq(automodRules.id, rule.id));
  await writeAudit(ctx.db, ctx.client, { guildId: ctx.guildId, actorType: "user", actorId: ctx.actorId, source: ctx.source === "dashboard" ? "dashboard" : "command", eventType: event, targetType: "automod_rule", targetId: String(rule.id), payload: { type: rule.type, ...payload }, group: "settings" });
}

const typeSchema = z.enum(AUTOMOD_TYPES);

export const automodRuleSet = defineAction({
  name: "automod.rule_set",
  rights: "admin",
  input: z.object({ type: typeSchema, enabled: z.boolean().optional(), limit: z.number().int().min(1).max(100).optional(), seconds: z.number().int().min(0).max(3600).optional() }),
  command: "/automod regel",
  dashboard: "offen",
  async run(ctx, input) {
    const rule = await getOrCreate(ctx, input.type);
    if (input.enabled !== undefined) rule.enabled = input.enabled;
    if (input.limit !== undefined) rule.config.limit = input.limit;
    if (input.seconds !== undefined) rule.config.seconds = input.seconds;
    await save(ctx, rule, "automod.rule_set", { enabled: rule.enabled, limit: rule.config.limit, seconds: rule.config.seconds });
    return rule;
  }
});

export const automodListEdit = defineAction({
  name: "automod.list_edit",
  rights: "admin",
  input: z.object({ type: z.enum(["links", "words"]), op: z.enum(["add", "remove"]), value: z.string().trim().toLowerCase().min(1).max(100) }),
  command: "/automod liste",
  dashboard: "offen",
  async run(ctx, input) {
    const rule = await getOrCreate(ctx, input.type);
    const set = new Set(rule.config.list);
    if (input.op === "add") set.add(input.value);
    else set.delete(input.value);
    rule.config.list = [...set].slice(0, 500);
    await save(ctx, rule, "automod.list_edit", { op: input.op, value: input.value });
    return { count: rule.config.list.length };
  }
});

export const automodStepSet = defineAction({
  name: "automod.step_set",
  rights: "admin",
  input: z.object({ type: typeSchema, after: z.number().int().min(1).max(50), action: z.enum(STEP_ACTIONS), seconds: z.number().int().min(60).max(28 * 86400).optional() }),
  command: "/automod stufe",
  dashboard: "offen",
  async run(ctx, input) {
    if (input.action === "timeout" && !input.seconds) throw new ActionError("automod.step_needs_seconds");
    const rule = await getOrCreate(ctx, input.type);
    const step: Step = { after: input.after, action: input.action, ...(input.action === "timeout" ? { seconds: input.seconds } : {}) };
    rule.config.steps = [...rule.config.steps.filter((s) => s.after !== input.after), step].sort((a, b) => a.after - b.after);
    await save(ctx, rule, "automod.step_set", { step });
    return { step };
  }
});

export const automodStepRemove = defineAction({
  name: "automod.step_remove",
  rights: "admin",
  input: z.object({ type: typeSchema, after: z.number().int().min(1).max(50) }),
  command: "/automod stufe-entfernen",
  dashboard: "offen",
  async run(ctx, input) {
    const rule = await getOrCreate(ctx, input.type);
    if (!rule.config.steps.some((s) => s.after === input.after)) throw new ActionError("automod.step_missing");
    rule.config.steps = rule.config.steps.filter((s) => s.after !== input.after);
    await save(ctx, rule, "automod.step_remove", { after: input.after });
    return {};
  }
});

export const automodOverview = defineAction({
  name: "automod.overview",
  rights: "admin",
  input: z.object({}),
  command: "/automod anzeigen",
  dashboard: "offen",
  async run(ctx) {
    const stored = new Map((await loadRules(ctx.db, ctx.guildId)).map((r) => [r.type, r]));
    return { rules: AUTOMOD_TYPES.map((t) => stored.get(t) ?? { id: 0, type: t, enabled: false, config: DEFAULT_CONFIG[t] }) };
  }
});

// ---------- Auto-Rollen ----------

const roleId = z.string().regex(ID_PATTERN);

/** Emoji als stabiler Schlüssel: Unicode-Zeichen oder die ID eines eigenen Emojis (<:name:id>). */
export function emojiKey(raw: string): string {
  const m = raw.trim().match(/^<a?:\w+:(\d+)>$/);
  return m ? m[1]! : raw.trim();
}

export const autoroleAdd = defineAction({
  name: "autorole.add",
  rights: "admin",
  input: z.object({ trigger: z.enum(["join", "reaction"]), roleId, messageId: z.string().regex(ID_PATTERN).optional(), emoji: z.string().min(1).max(100).optional() }),
  command: "/autorollen hinzufuegen",
  dashboard: "offen",
  async run(ctx, input) {
    const guild = guildOf(ctx);
    const role = guild.roles.cache.get(input.roleId);
    if (!role || role.managed || role.id === guild.id || !role.editable) throw new ActionError("autorole.bad_role");
    if (input.trigger === "reaction" && (!input.messageId || !input.emoji)) throw new ActionError("autorole.needs_reaction");
    const [row] = await ctx.db
      .insert(autoRoles)
      .values({ guildId: ctx.guildId, trigger: input.trigger, roleId: input.roleId, messageId: input.trigger === "reaction" ? input.messageId! : null, emoji: input.trigger === "reaction" ? emojiKey(input.emoji!) : null })
      .returning();
    await writeAudit(ctx.db, ctx.client, { guildId: ctx.guildId, actorType: "user", actorId: ctx.actorId, source: ctx.source === "dashboard" ? "dashboard" : "command", eventType: "autorole.added", targetType: "role", targetId: input.roleId, payload: { trigger: input.trigger, messageId: input.messageId ?? null, emoji: input.emoji ?? null }, group: "settings" });
    return { id: row!.id };
  }
});

export const autoroleRemove = defineAction({
  name: "autorole.remove",
  rights: "admin",
  input: z.object({ id: z.number().int() }),
  command: "/autorollen entfernen",
  dashboard: "offen",
  async run(ctx, input) {
    const gone = await ctx.db.delete(autoRoles).where(and(eq(autoRoles.id, input.id), eq(autoRoles.guildId, ctx.guildId))).returning();
    if (gone.length === 0) throw new ActionError("autorole.not_found");
    await writeAudit(ctx.db, ctx.client, { guildId: ctx.guildId, actorType: "user", actorId: ctx.actorId, source: ctx.source === "dashboard" ? "dashboard" : "command", eventType: "autorole.removed", targetType: "role", targetId: gone[0]!.roleId, group: "settings" });
    return {};
  }
});

export const autoroleList = defineAction({
  name: "autorole.list",
  rights: "admin",
  input: z.object({}),
  command: "/autorollen liste",
  dashboard: "offen",
  async run(ctx) {
    return { rows: await ctx.db.select().from(autoRoles).where(eq(autoRoles.guildId, ctx.guildId)).orderBy(asc(autoRoles.id)) };
  }
});
