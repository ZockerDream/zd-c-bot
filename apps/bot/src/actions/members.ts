import { z } from "zod";
import { ActionError, defineAction } from "../core/action.js";
import { writeAudit } from "../core/audit.js";
import type { Ctx } from "../core/ctx.js";
import { ID_PATTERN, fetchMember, guildOf } from "../core/guild-utils.js";
import { warnCount } from "./moderation.js";

const userId = z.string().regex(ID_PATTERN);
const PAGE_SIZE = 10;

export const memberInfo = defineAction({
  name: "member.info",
  rights: "admin",
  input: z.object({ userId }),
  command: "/mitglied info",
  dashboard: "offen",
  async run(ctx, input) {
    const guild = guildOf(ctx);
    const member = await fetchMember(guild, input.userId);
    const banned = member ? null : await guild.bans.fetch(input.userId).catch(() => null);
    if (!member && !banned) throw new ActionError("mod.target_not_found");
    const timeoutUntil = member?.communicationDisabledUntilTimestamp && member.communicationDisabledUntilTimestamp > Date.now() ? member.communicationDisabledUntilTimestamp : null;
    return {
      userId: input.userId,
      displayName: member?.displayName ?? banned?.user.username ?? input.userId,
      avatarUrl: member?.displayAvatarURL() ?? banned?.user.displayAvatarURL() ?? null,
      joinedAt: member?.joinedTimestamp ?? null,
      createdAt: (member?.user ?? banned?.user)?.createdTimestamp ?? null,
      roles: member ? [...member.roles.cache.values()].filter((r) => r.id !== guild.id).map((r) => r.id) : [],
      warnings: await warnCount(ctx, input.userId),
      banned: !!banned,
      timeoutUntil
    };
  }
});

export const memberList = defineAction({
  name: "member.list",
  rights: "admin",
  input: z.object({ query: z.string().max(40).optional(), page: z.number().int().min(1).default(1) }),
  command: "/mitglied liste",
  dashboard: "offen",
  async run(ctx, input) {
    const guild = guildOf(ctx);
    const all = await guild.members.fetch();
    const q = input.query?.trim().toLowerCase();
    const matches = [...all.values()]
      .filter((m) => !q || m.displayName.toLowerCase().includes(q) || m.user.username.toLowerCase().includes(q) || m.roles.cache.some((r) => r.name.toLowerCase().includes(q)))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
    const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
    const page = Math.min(input.page, pages);
    const rows = matches.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((m) => ({
      userId: m.id,
      name: m.displayName,
      roles: [...m.roles.cache.values()].filter((r) => r.id !== guild.id).map((r) => r.name)
    }));
    return { rows, page, pages, total: matches.length };
  }
});

async function changeRole(ctx: Ctx, input: { userId: string; roleId: string }, add: boolean) {
  const guild = guildOf(ctx);
  const member = await fetchMember(guild, input.userId);
  if (!member) throw new ActionError("mod.target_not_found");
  const role = guild.roles.cache.get(input.roleId) ?? (await guild.roles.fetch(input.roleId).catch(() => null));
  if (!role) throw new ActionError("mod.target_not_found");
  if (role.managed || role.id === guild.id) throw new ActionError("member.role_managed");
  const user = `<@${member.id}>`;
  if (add && member.roles.cache.has(role.id)) throw new ActionError("member.role_has", { user, role: `<@&${role.id}>` });
  if (!add && !member.roles.cache.has(role.id)) throw new ActionError("member.role_missing", { user, role: `<@&${role.id}>` });
  // Der Ausführende darf nur Rollen unterhalb seiner eigenen höchsten Rolle vergeben (Eigentümer immer).
  if (guild.ownerId !== ctx.actorId && ctx.source !== "system") {
    const actor = await fetchMember(guild, ctx.actorId);
    if (actor && actor.roles.highest.comparePositionTo(role) <= 0) throw new ActionError("mod.hierarchy_actor");
  }
  if (!role.editable) throw new ActionError("mod.hierarchy_bot");
  await (add ? member.roles.add(role, `zd-c bot: ${ctx.actorId}`) : member.roles.remove(role, `zd-c bot: ${ctx.actorId}`)).catch(() => {
    throw new ActionError("mod.missing_permission");
  });
  await writeAudit(ctx.db, ctx.client, {
    guildId: ctx.guildId,
    actorType: ctx.source === "dashboard" ? "dashboard" : "user",
    actorId: ctx.actorId,
    source: ctx.source === "dashboard" ? "dashboard" : "command",
    eventType: add ? "member.role_added" : "member.role_removed",
    targetType: "user",
    targetId: member.id,
    payload: { roleId: role.id },
    group: "members"
  });
  return { user, role: `<@&${role.id}>` };
}

const roleInput = z.object({ userId, roleId: z.string().regex(ID_PATTERN) });

export const memberRoleAdd = defineAction({
  name: "member.role_add",
  rights: "admin",
  input: roleInput,
  command: "/mitglied rolle-geben",
  dashboard: "offen",
  run: (ctx, input) => changeRole(ctx, input, true)
});

export const memberRoleRemove = defineAction({
  name: "member.role_remove",
  rights: "admin",
  input: roleInput,
  command: "/mitglied rolle-entfernen",
  dashboard: "offen",
  run: (ctx, input) => changeRole(ctx, input, false)
});

export const memberNick = defineAction({
  name: "member.nick",
  rights: "admin",
  input: z.object({ userId, nick: z.string().max(32).optional() }),
  command: "/mitglied spitzname",
  dashboard: "offen",
  async run(ctx, input) {
    const guild = guildOf(ctx);
    const member = await fetchMember(guild, input.userId);
    if (!member) throw new ActionError("mod.target_not_found");
    if (!member.manageable) throw new ActionError("mod.hierarchy_bot");
    const old = member.nickname;
    await member.setNickname(input.nick?.trim() || null, `zd-c bot: ${ctx.actorId}`).catch(() => {
      throw new ActionError("mod.missing_permission");
    });
    await writeAudit(ctx.db, ctx.client, {
      guildId: ctx.guildId,
      actorType: ctx.source === "dashboard" ? "dashboard" : "user",
      actorId: ctx.actorId,
      source: ctx.source === "dashboard" ? "dashboard" : "command",
      eventType: "member.nick_changed",
      targetType: "user",
      targetId: member.id,
      payload: { old, new: input.nick?.trim() || null },
      group: "members"
    });
    return { user: `<@${member.id}>`, nick: input.nick?.trim() || null };
  }
});
