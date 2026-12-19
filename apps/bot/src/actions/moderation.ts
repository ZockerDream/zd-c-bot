import { and, count, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { memberEvents, moderationActions } from "@zdc/db";
import { ActionError, defineAction } from "../core/action.js";
import { writeAudit } from "../core/audit.js";
import type { Ctx } from "../core/ctx.js";
import { ID_PATTERN, assertCanModerate, fetchMember, guildOf } from "../core/guild-utils.js";

const userId = z.string().regex(ID_PATTERN);
const reason = z.string().max(400).optional();

type ModType = "warn" | "timeout" | "untimeout" | "kick" | "ban" | "unban";

async function record(ctx: Ctx, type: ModType, targetId: string, why: string | undefined, durationSeconds?: number): Promise<void> {
  const moderator = ctx.source === "automod" ? "automod" : ctx.actorId;
  await ctx.db.insert(moderationActions).values({
    guildId: ctx.guildId,
    targetUserId: targetId,
    moderatorUserId: moderator,
    type,
    reason: why ?? null,
    durationSeconds: durationSeconds ?? null,
    source: ctx.source === "dashboard" ? "dashboard" : ctx.source === "automod" ? "automod" : "command"
  });
  if (type !== "warn") {
    await ctx.db.insert(memberEvents).values({
      guildId: ctx.guildId,
      userId: targetId,
      type: type === "untimeout" ? "timeout" : type === "unban" ? "ban" : type,
      oldValue: type === "untimeout" || type === "unban" ? { active: true } : null,
      newValue: durationSeconds ? { seconds: durationSeconds } : type === "untimeout" || type === "unban" ? { active: false } : null,
      actorUserId: moderator
    });
  }
  await writeAudit(ctx.db, ctx.client, {
    guildId: ctx.guildId,
    actorType: ctx.source === "dashboard" ? "dashboard" : ctx.source === "automod" ? "system" : "user",
    actorId: moderator,
    source: ctx.source === "dashboard" ? "dashboard" : ctx.source === "automod" ? "automod" : "command",
    eventType: `moderation.${type}`,
    targetType: "user",
    targetId,
    payload: { reason: why ?? null, durationSeconds: durationSeconds ?? null },
    group: "moderation"
  });
}

export async function warnCount(ctx: Pick<Ctx, "db" | "guildId">, targetId: string): Promise<number> {
  const [row] = await ctx.db
    .select({ n: count() })
    .from(moderationActions)
    .where(and(eq(moderationActions.guildId, ctx.guildId), eq(moderationActions.targetUserId, targetId), eq(moderationActions.type, "warn")));
  return row?.n ?? 0;
}

export const modWarn = defineAction({
  name: "mod.warn",
  rights: "admin",
  input: z.object({ userId, reason }),
  command: "/mod warn",
  dashboard: "offen",
  async run(ctx, input) {
    const guild = guildOf(ctx);
    const target = await fetchMember(guild, input.userId);
    await assertCanModerate(ctx, guild, target, input.userId);
    await record(ctx, "warn", input.userId, input.reason);
    return { warnings: await warnCount(ctx, input.userId) };
  }
});

export const modTimeout = defineAction({
  name: "mod.timeout",
  rights: "admin",
  input: z.object({ userId, durationSeconds: z.number().int().min(60).max(28 * 86400), reason }),
  command: "/mod timeout",
  dashboard: "offen",
  async run(ctx, input) {
    const guild = guildOf(ctx);
    const target = await fetchMember(guild, input.userId);
    if (!target) throw new ActionError("mod.target_not_found");
    await assertCanModerate(ctx, guild, target, input.userId);
    if (!target.moderatable) throw new ActionError("mod.hierarchy_bot");
    await target.timeout(input.durationSeconds * 1000, input.reason ?? undefined).catch(() => {
      throw new ActionError("mod.missing_permission");
    });
    await record(ctx, "timeout", input.userId, input.reason, input.durationSeconds);
    return {};
  }
});

export const modKick = defineAction({
  name: "mod.kick",
  rights: "admin",
  input: z.object({ userId, reason }),
  command: "/mod kick",
  dashboard: "offen",
  async run(ctx, input) {
    const guild = guildOf(ctx);
    const target = await fetchMember(guild, input.userId);
    if (!target) throw new ActionError("mod.target_not_found");
    await assertCanModerate(ctx, guild, target, input.userId);
    if (!target.kickable) throw new ActionError("mod.hierarchy_bot");
    await target.kick(input.reason ?? undefined).catch(() => {
      throw new ActionError("mod.missing_permission");
    });
    await record(ctx, "kick", input.userId, input.reason);
    return {};
  }
});

export const modBan = defineAction({
  name: "mod.ban",
  rights: "admin",
  input: z.object({ userId, reason, deleteMessageSeconds: z.number().int().min(0).max(604800).optional() }),
  command: "/mod ban",
  dashboard: "offen",
  async run(ctx, input) {
    const guild = guildOf(ctx);
    const target = await fetchMember(guild, input.userId);
    await assertCanModerate(ctx, guild, target, input.userId);
    if (target && !target.bannable) throw new ActionError("mod.hierarchy_bot");
    await guild.members.ban(input.userId, { reason: input.reason ?? undefined, deleteMessageSeconds: input.deleteMessageSeconds }).catch(() => {
      throw new ActionError("mod.missing_permission");
    });
    await record(ctx, "ban", input.userId, input.reason);
    return {};
  }
});

export const modLift = defineAction({
  name: "mod.lift",
  rights: "admin",
  input: z.object({ userId, reason }),
  command: "/mod aufheben",
  dashboard: "offen",
  async run(ctx, input) {
    const guild = guildOf(ctx);
    let lifted = 0;
    const banned = await guild.bans.fetch(input.userId).catch(() => null);
    if (banned) {
      await guild.members.unban(input.userId, input.reason ?? undefined).catch(() => {
        throw new ActionError("mod.missing_permission");
      });
      await record(ctx, "unban", input.userId, input.reason);
      lifted += 1;
    }
    const member = await fetchMember(guild, input.userId);
    if (member?.communicationDisabledUntilTimestamp && member.communicationDisabledUntilTimestamp > Date.now()) {
      await member.timeout(null, input.reason ?? undefined).catch(() => {
        throw new ActionError("mod.missing_permission");
      });
      await record(ctx, "untimeout", input.userId, input.reason);
      lifted += 1;
    }
    if (lifted === 0) throw new ActionError("mod.nothing_to_lift", { user: `<@${input.userId}>` });
    return { lifted };
  }
});

export const modHistory = defineAction({
  name: "mod.history",
  rights: "admin",
  input: z.object({ userId, limit: z.number().int().min(1).max(50).default(15) }),
  command: "/mod verlauf",
  dashboard: "offen",
  async run(ctx, input) {
    const rows = await ctx.db
      .select()
      .from(moderationActions)
      .where(and(eq(moderationActions.guildId, ctx.guildId), eq(moderationActions.targetUserId, input.userId)))
      .orderBy(desc(moderationActions.createdAt))
      .limit(input.limit);
    return { rows };
  }
});
