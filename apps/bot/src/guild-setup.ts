import { and, eq } from "drizzle-orm";
import type { Guild } from "discord.js";
import { type Db, auditLog, guildSettings, guilds, ticketCategories } from "@zdc/db";
import { ADMIN_ROLE_NAME, SETTING_DASHBOARD_ROLE_ID } from "@zdc/shared";

/** Legt den Server in der Datenbank an und erstellt die Verwaltungsrolle, falls sie fehlt. */
export async function setupGuild(db: Db, guild: Guild): Promise<void> {
  // Feste Ticket-Kategorie „Datenschutz“ (Löschwünsche). Gibt es auf jedem Server.
  await db
    .insert(ticketCategories)
    .values({ guildId: guild.id, name: "Datenschutz", systemKind: "privacy" })
    .onConflictDoNothing();

  await db
    .insert(guilds)
    .values({ guildId: guild.id, name: guild.name })
    .onConflictDoUpdate({ target: guilds.guildId, set: { name: guild.name, leftAt: null } });

  const [stored] = await db
    .select()
    .from(guildSettings)
    .where(and(eq(guildSettings.guildId, guild.id), eq(guildSettings.key, SETTING_DASHBOARD_ROLE_ID)));
  const storedId = typeof stored?.value === "string" ? stored.value : undefined;
  if (storedId && guild.roles.cache.has(storedId)) return;

  const existing = guild.roles.cache.find((r) => r.name === ADMIN_ROLE_NAME);
  const role = existing ?? (await guild.roles.create({ name: ADMIN_ROLE_NAME, reason: "zd-c bot: Verwaltungsrolle für das Dashboard" }));

  await db
    .insert(guildSettings)
    .values({ guildId: guild.id, key: SETTING_DASHBOARD_ROLE_ID, value: role.id, updatedBy: "system" })
    .onConflictDoUpdate({
      target: [guildSettings.guildId, guildSettings.key],
      set: { value: role.id, updatedAt: new Date(), updatedBy: "system" }
    });
  await db.insert(auditLog).values({
    guildId: guild.id,
    actorType: "system",
    eventType: existing ? "dashboard_role.linked" : "dashboard_role.created",
    targetType: "role",
    targetId: role.id
  });
}
