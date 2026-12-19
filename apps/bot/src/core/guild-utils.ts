import type { Guild, GuildMember } from "discord.js";
import { ActionError } from "./action.js";
import type { Ctx } from "./ctx.js";

export const ID_PATTERN = /^\d{15,25}$/;

export function guildOf(ctx: Ctx): Guild {
  const guild = ctx.client.guilds.cache.get(ctx.guildId);
  if (!guild) throw new ActionError("common.guild_only");
  return guild;
}

export async function fetchMember(guild: Guild, userId: string): Promise<GuildMember | null> {
  return guild.members.fetch(userId).catch(() => null);
}

export function formatDuration(ctx: Ctx, seconds: number): string {
  const key = `mod.duration.${seconds}` as Parameters<Ctx["t"]>[0];
  const known = [600, 3600, 86400, 604800].includes(seconds);
  return known ? ctx.t(key) : `${seconds}s`;
}

/**
 * Prüft, ob die Maßnahme gegen das Ziel erlaubt ist: nicht gegen sich selbst, den Bot oder den Eigentümer,
 * und nur gegen Mitglieder, die in der Rollenhierarchie unter dem Ausführenden und dem Bot stehen.
 * Auto-Mod und System handeln ohne Ausführenden-Hierarchie.
 */
export async function assertCanModerate(ctx: Ctx, guild: Guild, target: GuildMember | null, targetId: string): Promise<void> {
  const automatic = ctx.source === "automod" || ctx.source === "system";
  if (!automatic && targetId === ctx.actorId) throw new ActionError("mod.target_self");
  if (targetId === ctx.client.user?.id) throw new ActionError("mod.target_bot");
  if (targetId === guild.ownerId) throw new ActionError("mod.target_owner");
  if (!target || automatic) return;
  if (guild.ownerId === ctx.actorId) return;
  const actor = await fetchMember(guild, ctx.actorId);
  if (actor && actor.roles.highest.comparePositionTo(target.roles.highest) <= 0) throw new ActionError("mod.hierarchy_actor");
}
