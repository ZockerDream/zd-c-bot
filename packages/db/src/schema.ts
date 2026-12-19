import { bigint, bigserial, boolean, check, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// Discord-IDs sind Snowflakes und werden immer als text gespeichert (nie als JS-number).

export const guilds = pgTable("guilds", {
  guildId: text("guild_id").primaryKey(),
  name: text("name").notNull(),
  joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  leftAt: timestamp("left_at", { withTimezone: true })
});

export const guildSettings = pgTable(
  "guild_settings",
  {
    guildId: text("guild_id").notNull(),
    key: text("key").notNull(),
    value: jsonb("value").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: text("updated_by")
  },
  (t) => [primaryKey({ columns: [t.guildId, t.key] })]
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    guildId: text("guild_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    actorType: text("actor_type").notNull(), // user | bot | dashboard | system
    actorId: text("actor_id"),
    source: text("source"), // dashboard | command (bei Einstellungsänderungen)
    eventType: text("event_type").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    payload: jsonb("payload").notNull().default({})
  },
  (t) => [index("audit_log_guild_created_idx").on(t.guildId, t.createdAt)]
);

// ---------- Mitglieder und Moderation ----------

export const memberEvents = pgTable(
  "member_events",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    type: text("type").notNull(), // join | leave | kick | ban | timeout | role_change | nick_change | avatar_change | username_change
    oldValue: jsonb("old_value"),
    newValue: jsonb("new_value"),
    actorUserId: text("actor_user_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("member_events_guild_user_idx").on(t.guildId, t.userId, t.createdAt)]
);

export const moderationActions = pgTable(
  "moderation_actions",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    guildId: text("guild_id").notNull(),
    targetUserId: text("target_user_id").notNull(),
    moderatorUserId: text("moderator_user_id").notNull(), // 'automod' bei Auto-Mod
    type: text("type").notNull(), // warn | timeout | kick | ban | unban | untimeout
    reason: text("reason"),
    durationSeconds: integer("duration_seconds"),
    source: text("source").notNull(), // command | dashboard | automod
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("moderation_actions_target_idx").on(t.guildId, t.targetUserId, t.createdAt)]
);

// ---------- Bank und Casino ----------

export const bankAccounts = pgTable(
  "bank_accounts",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(), // nach Löschwunsch: Pseudonym
    balance: bigint("balance", { mode: "bigint" }).notNull(),
    lastDailyAt: timestamp("last_daily_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [primaryKey({ columns: [t.guildId, t.userId] }), check("bank_balance_nonneg", sql`${t.balance} >= 0`)]
);

export const bankLedger = pgTable(
  "bank_ledger",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    guildId: text("guild_id").notNull(),
    accountUserId: text("account_user_id").notNull(),
    delta: bigint("delta", { mode: "bigint" }).notNull(),
    balanceAfter: bigint("balance_after", { mode: "bigint" }).notNull(),
    reason: text("reason").notNull(),
    refId: text("ref_id"),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("bank_ledger_account_idx").on(t.guildId, t.accountUserId, t.createdAt)]
);

export const gameRounds = pgTable(
  "game_rounds",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    game: text("game").notNull(), // blackjack | roulette
    stake: bigint("stake", { mode: "bigint" }).notNull(),
    payout: bigint("payout", { mode: "bigint" }),
    status: text("status").notNull().default("open"), // open | settled
    state: jsonb("state").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    settledAt: timestamp("settled_at", { withTimezone: true })
  },
  (t) => [index("game_rounds_user_idx").on(t.guildId, t.userId, t.createdAt)]
);

// ---------- Tickets ----------

export const ticketCategories = pgTable(
  "ticket_categories",
  {
    id: serial("id").primaryKey(),
    guildId: text("guild_id").notNull(),
    name: text("name").notNull(),
    supportRoleId: text("support_role_id"),
    systemKind: text("system_kind"), // 'privacy' = feste Kategorie „Datenschutz“
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [uniqueIndex("ticket_categories_guild_name_idx").on(t.guildId, t.name)]
);

export const tickets = pgTable(
  "tickets",
  {
    id: serial("id").primaryKey(),
    guildId: text("guild_id").notNull(),
    categoryId: integer("category_id").notNull(),
    channelId: text("channel_id"),
    openerUserId: text("opener_user_id").notNull(),
    assigneeUserId: text("assignee_user_id"),
    subject: text("subject"),
    priority: text("priority").notNull().default("normal"), // low | normal | high
    status: text("status").notNull().default("open"), // open | closed
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true })
  },
  (t) => [index("tickets_guild_status_idx").on(t.guildId, t.status)]
);

export const ticketTranscripts = pgTable("ticket_transcripts", {
  ticketId: integer("ticket_id").primaryKey(),
  guildId: text("guild_id").notNull(),
  content: jsonb("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

// ---------- Auto-Rollen und Auto-Mod ----------

export const autoRoles = pgTable("auto_roles", {
  id: serial("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  trigger: text("trigger").notNull(), // join | reaction
  roleId: text("role_id").notNull(),
  messageId: text("message_id"),
  emoji: text("emoji")
});

export const automodRules = pgTable(
  "automod_rules",
  {
    id: serial("id").primaryKey(),
    guildId: text("guild_id").notNull(),
    type: text("type").notNull(), // spam | links | words | mentions | raid
    config: jsonb("config").notNull().default({}), // inkl. steps: [{ after, action, seconds? }]
    enabled: boolean("enabled").notNull().default(true)
  },
  (t) => [uniqueIndex("automod_rules_guild_type_idx").on(t.guildId, t.type)]
);

export const automodOffenses = pgTable(
  "automod_offenses",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    ruleId: integer("rule_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("automod_offenses_user_idx").on(t.guildId, t.userId, t.ruleId, t.createdAt)]
);

// ---------- Musik ----------

export const musicPlaylists = pgTable(
  "music_playlists",
  {
    id: serial("id").primaryKey(),
    guildId: text("guild_id").notNull(),
    ownerUserId: text("owner_user_id"), // leer = Server-Playlist
    scope: text("scope").notNull(), // user | guild
    name: text("name").notNull(),
    shareCode: text("share_code").unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("music_playlists_guild_idx").on(t.guildId, t.scope)]
);

export const musicPlaylistTracks = pgTable("music_playlist_tracks", {
  id: serial("id").primaryKey(),
  playlistId: integer("playlist_id").notNull(),
  position: integer("position").notNull(),
  title: text("title").notNull(),
  artist: text("artist"),
  uri: text("uri").notNull(),
  durationMs: bigint("duration_ms", { mode: "number" })
});
