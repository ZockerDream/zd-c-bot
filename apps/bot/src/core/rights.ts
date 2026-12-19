import { PermissionFlagsBits, type Guild, type GuildMember } from "discord.js";
import type { Db } from "@zdc/db";
import { SETTING_DASHBOARD_ROLE_ID } from "@zdc/shared";
import { getSetting } from "./settings-store.js";

/** Verwaltungsrecht: Server-Eigentümer oder Mitglied mit der gespeicherten Verwaltungsrolle (Prüfung über die ID). */
export async function isAdminMember(db: Db, guild: Guild, member: GuildMember): Promise<boolean> {
  if (guild.ownerId === member.id) return true;
  const roleId = await getSetting<string | null>(db, guild.id, SETTING_DASHBOARD_ROLE_ID);
  if (roleId) return member.roles.cache.has(roleId);
  // Solange keine Rolle verknüpft ist, dürfen Administratoren (Discord-Recht) verwalten.
  return member.permissions.has(PermissionFlagsBits.Administrator);
}
