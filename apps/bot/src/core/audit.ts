import { EmbedBuilder } from "discord.js";
import { auditLog, type Db } from "@zdc/db";
import type { Client } from "discord.js";
import { getSetting } from "./settings-store.js";

export interface AuditEntry {
  guildId: string;
  actorType: "user" | "bot" | "dashboard" | "system";
  actorId?: string | null;
  source?: "dashboard" | "command" | "automod" | null;
  eventType: string;
  targetType?: string | null;
  targetId?: string | null;
  payload?: Record<string, unknown>;
  /** Log-Gruppe aus den Einstellungen (logs.<gruppe>), steuert das Spiegeln in den Log-Kanal. */
  group?: "members" | "messages" | "moderation" | "bank" | "tickets" | "settings";
}

/** Schreibt einen Audit-Eintrag und spiegelt ihn, falls eingestellt, in den Log-Kanal. */
export async function writeAudit(db: Db, client: Client | null, entry: AuditEntry): Promise<void> {
  await db.insert(auditLog).values({
    guildId: entry.guildId,
    actorType: entry.actorType,
    actorId: entry.actorId ?? null,
    source: entry.source ?? null,
    eventType: entry.eventType,
    targetType: entry.targetType ?? null,
    targetId: entry.targetId ?? null,
    payload: (entry.payload ?? {}) as never
  });
  if (!client) return;
  try {
    const channelId = await getSetting<string | null>(db, entry.guildId, "logs.channel");
    if (!channelId) return;
    if (entry.group && entry.group !== "settings") {
      const enabled = await getSetting<boolean>(db, entry.guildId, `logs.${entry.group}`);
      if (!enabled) return;
    }
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased() || !("send" in channel)) return;
    const embed = new EmbedBuilder()
      .setTitle(entry.eventType)
      .setTimestamp(new Date())
      .setDescription(
        [entry.actorId ? `Von: <@${entry.actorId}>` : null, entry.targetId ? `Ziel: ${entry.targetType ?? ""} ${entry.targetId}` : null]
          .filter(Boolean)
          .join("\n") || null
      );
    await channel.send({ embeds: [embed] });
  } catch {
    // Der Log-Kanal ist optional. Fehler dort dürfen die eigentliche Aktion nie stören.
  }
}
