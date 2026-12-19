CREATE TABLE "auto_roles" (
	"id" serial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"trigger" text NOT NULL,
	"role_id" text NOT NULL,
	"message_id" text,
	"emoji" text
);
--> statement-breakpoint
CREATE TABLE "automod_offenses" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"user_id" text NOT NULL,
	"rule_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "automod_rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"type" text NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bank_accounts" (
	"guild_id" text NOT NULL,
	"user_id" text NOT NULL,
	"balance" bigint NOT NULL,
	"last_daily_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_accounts_guild_id_user_id_pk" PRIMARY KEY("guild_id","user_id"),
	CONSTRAINT "bank_balance_nonneg" CHECK ("bank_accounts"."balance" >= 0)
);
--> statement-breakpoint
CREATE TABLE "bank_ledger" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"account_user_id" text NOT NULL,
	"delta" bigint NOT NULL,
	"balance_after" bigint NOT NULL,
	"reason" text NOT NULL,
	"ref_id" text,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_ledger_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "game_rounds" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"user_id" text NOT NULL,
	"game" text NOT NULL,
	"stake" bigint NOT NULL,
	"payout" bigint,
	"status" text DEFAULT 'open' NOT NULL,
	"state" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"settled_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "member_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"user_id" text NOT NULL,
	"type" text NOT NULL,
	"old_value" jsonb,
	"new_value" jsonb,
	"actor_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moderation_actions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"target_user_id" text NOT NULL,
	"moderator_user_id" text NOT NULL,
	"type" text NOT NULL,
	"reason" text,
	"duration_seconds" integer,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "music_playlist_tracks" (
	"id" serial PRIMARY KEY NOT NULL,
	"playlist_id" integer NOT NULL,
	"position" integer NOT NULL,
	"title" text NOT NULL,
	"artist" text,
	"uri" text NOT NULL,
	"duration_ms" bigint
);
--> statement-breakpoint
CREATE TABLE "music_playlists" (
	"id" serial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"owner_user_id" text,
	"scope" text NOT NULL,
	"name" text NOT NULL,
	"share_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "music_playlists_share_code_unique" UNIQUE("share_code")
);
--> statement-breakpoint
CREATE TABLE "ticket_categories" (
	"id" serial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"name" text NOT NULL,
	"support_role_id" text,
	"system_kind" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ticket_transcripts" (
	"ticket_id" integer PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"content" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tickets" (
	"id" serial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"category_id" integer NOT NULL,
	"channel_id" text,
	"opener_user_id" text NOT NULL,
	"assignee_user_id" text,
	"subject" text,
	"priority" text DEFAULT 'normal' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "automod_offenses_user_idx" ON "automod_offenses" USING btree ("guild_id","user_id","rule_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "automod_rules_guild_type_idx" ON "automod_rules" USING btree ("guild_id","type");--> statement-breakpoint
CREATE INDEX "bank_ledger_account_idx" ON "bank_ledger" USING btree ("guild_id","account_user_id","created_at");--> statement-breakpoint
CREATE INDEX "game_rounds_user_idx" ON "game_rounds" USING btree ("guild_id","user_id","created_at");--> statement-breakpoint
CREATE INDEX "member_events_guild_user_idx" ON "member_events" USING btree ("guild_id","user_id","created_at");--> statement-breakpoint
CREATE INDEX "moderation_actions_target_idx" ON "moderation_actions" USING btree ("guild_id","target_user_id","created_at");--> statement-breakpoint
CREATE INDEX "music_playlists_guild_idx" ON "music_playlists" USING btree ("guild_id","scope");--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_categories_guild_name_idx" ON "ticket_categories" USING btree ("guild_id","name");--> statement-breakpoint
CREATE INDEX "tickets_guild_status_idx" ON "tickets" USING btree ("guild_id","status");