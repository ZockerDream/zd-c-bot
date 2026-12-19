import { bigserial, index, jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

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
