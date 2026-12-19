import { AuditLogEvent, Events, type Guild, type GuildMember, type PartialGuildMember } from "discord.js";
import { memberEvents } from "@zdc/db";
import type { App } from "../app.js";
import { writeAudit } from "../core/audit.js";

type EventType = "join" | "leave" | "kick" | "ban" | "unban" | "timeout" | "role_change" | "nick_change" | "avatar_change" | "username_change";

/** Wer hat die Aktion ausgeführt? Steht nur im Discord-Audit-Log und braucht „Audit-Log anzeigen“. */
async function findExecutor(guild: Guild, type: AuditLogEvent, targetId: string): Promise<string | null> {
  try {
    const logs = await guild.fetchAuditLogs({ type, limit: 6 });
    const entry = logs.entries.find((e) => e.targetId === targetId && Date.now() - e.createdTimestamp < 15_000);
    return entry?.executorId ?? null;
  } catch {
    return null;
  }
}

async function log(app: App, guildId: string, userId: string, type: EventType, oldValue: unknown, newValue: unknown, actor: string | null): Promise<void> {
  await app.db.insert(memberEvents).values({
    guildId,
    userId,
    type: type === "unban" ? "ban" : type,
    oldValue: (oldValue ?? null) as never,
    newValue: (newValue ?? null) as never,
    actorUserId: actor
  });
  await writeAudit(app.db, app.client, {
    guildId,
    actorType: actor ? "user" : "bot",
    actorId: actor,
    source: null,
    eventType: `member.${type}`,
    targetType: "user",
    targetId: userId,
    payload: { old: oldValue ?? null, new: newValue ?? null },
    group: "members"
  });
}

export function registerMemberEvents(app: App): void {
  const { client } = app;
  const botId = () => client.user?.id;
  /** Maßnahmen, die der Bot selbst ausgeführt hat, sind schon von der Aktion protokolliert. */
  const isOwn = (actor: string | null) => actor !== null && actor === botId();
  const safe = (fn: () => Promise<void>) => fn().catch((err) => console.error("Ereignis-Fehler:", err));

  client.on(Events.GuildMemberAdd, (m) =>
    safe(async () => {
      await log(app, m.guild.id, m.id, "join", null, { username: m.user.username, createdAt: m.user.createdTimestamp }, null);
    })
  );

  client.on(Events.GuildMemberRemove, (m) =>
    safe(async () => {
      const kicker = await findExecutor(m.guild, AuditLogEvent.MemberKick, m.id);
      if (kicker) {
        if (!isOwn(kicker)) await log(app, m.guild.id, m.id, "kick", null, null, kicker);
        return;
      }
      await log(app, m.guild.id, m.id, "leave", null, null, null);
    })
  );

  client.on(Events.GuildBanAdd, (ban) =>
    safe(async () => {
      const actor = await findExecutor(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id);
      if (!isOwn(actor)) await log(app, ban.guild.id, ban.user.id, "ban", null, { reason: ban.reason ?? null }, actor);
    })
  );

  client.on(Events.GuildBanRemove, (ban) =>
    safe(async () => {
      const actor = await findExecutor(ban.guild, AuditLogEvent.MemberBanRemove, ban.user.id);
      if (!isOwn(actor)) await log(app, ban.guild.id, ban.user.id, "unban", { active: true }, { active: false }, actor);
    })
  );

  client.on(Events.GuildMemberUpdate, (oldM: GuildMember | PartialGuildMember, newM: GuildMember) =>
    safe(async () => {
      const guildId = newM.guild.id;
      if (!oldM.partial) {
        if (oldM.nickname !== newM.nickname) {
          const actor = await findExecutor(newM.guild, AuditLogEvent.MemberUpdate, newM.id);
          if (!isOwn(actor)) await log(app, guildId, newM.id, "nick_change", oldM.nickname, newM.nickname, actor);
        }
        if (oldM.avatar !== newM.avatar) await log(app, guildId, newM.id, "avatar_change", oldM.avatar, newM.avatar, null);
        const added = newM.roles.cache.filter((r) => !oldM.roles.cache.has(r.id)).map((r) => r.id);
        const removed = oldM.roles.cache.filter((r) => !newM.roles.cache.has(r.id)).map((r) => r.id);
        if (added.length || removed.length) {
          const actor = await findExecutor(newM.guild, AuditLogEvent.MemberRoleUpdate, newM.id);
          if (!isOwn(actor)) await log(app, guildId, newM.id, "role_change", { removed }, { added }, actor);
        }
      }
      const until = newM.communicationDisabledUntilTimestamp;
      const before = oldM.partial ? null : oldM.communicationDisabledUntilTimestamp;
      if (until !== before && until && until > Date.now()) {
        const actor = await findExecutor(newM.guild, AuditLogEvent.MemberUpdate, newM.id);
        if (!isOwn(actor)) await log(app, guildId, newM.id, "timeout", null, { until }, actor);
      }
    })
  );

  // Benutzerebene (Benutzername, globaler Avatar): gilt in allen Servern, in denen die Person Mitglied ist.
  // Dieses Ereignis kann den Presence-Intent brauchen und ist beim Aufsetzen zu prüfen.
  client.on(Events.UserUpdate, (oldU, newU) =>
    safe(async () => {
      for (const guild of client.guilds.cache.values()) {
        if (!guild.members.cache.has(newU.id)) continue;
        if (!oldU.partial && oldU.username !== newU.username) await log(app, guild.id, newU.id, "username_change", oldU.username, newU.username, null);
        if (!oldU.partial && oldU.avatar !== newU.avatar) await log(app, guild.id, newU.id, "avatar_change", oldU.avatar, newU.avatar, null);
      }
    })
  );
}
