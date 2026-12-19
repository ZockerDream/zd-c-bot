import {
  MessageFlags,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type GuildMember,
  type InteractionEditReplyOptions,
  type InteractionReplyOptions,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction
} from "discord.js";
import { ADMIN_ROLE_NAME } from "@zdc/shared";
import type { App } from "../app.js";
import { ActionError } from "./action.js";
import { makeCtx, type Ctx, type Source } from "./ctx.js";
import { isAdminMember } from "./rights.js";
import { getLocale } from "./settings-store.js";

export type AnyInteraction = ChatInputCommandInteraction | ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction;

export const EPHEMERAL = MessageFlags.Ephemeral;

/** Baut den Aktions-Kontext aus einer Interaktion. Gibt null zurück, wenn sie nicht auf einem Server stattfand. */
export async function ctxFrom(app: App, interaction: AnyInteraction, source: Source = "command"): Promise<{ ctx: Ctx; member: GuildMember } | null> {
  if (!interaction.guild || !interaction.member) return null;
  const member = interaction.member as GuildMember;
  const locale = await getLocale(app.db, interaction.guild.id);
  const ctx = makeCtx({ db: app.db, client: app.client, guildId: interaction.guild.id, actorId: interaction.user.id, source, locale, music: app.music });
  return { ctx, member };
}

export async function memberIsAdmin(app: App, interaction: AnyInteraction, member: GuildMember): Promise<boolean> {
  return interaction.guild ? isAdminMember(app.db, interaction.guild, member) : false;
}

/** Antwortet oder bearbeitet die Antwort, je nachdem, ob schon geantwortet wurde. */
export type Payload = Omit<InteractionReplyOptions, "flags"> & { flags?: typeof EPHEMERAL };

export async function respond(interaction: AnyInteraction, payload: Payload): Promise<void> {
  if (interaction.deferred || interaction.replied) {
    const { flags: _flags, ...rest } = payload;
    await interaction.editReply(rest as InteractionEditReplyOptions);
  } else {
    await interaction.reply(payload as InteractionReplyOptions);
  }
}

export async function replyText(interaction: AnyInteraction, content: string): Promise<void> {
  await respond(interaction, { content, flags: EPHEMERAL });
}

/** Fehlertext für den Benutzer. ActionError wird übersetzt, alles andere ist ein allgemeiner Fehler. */
export async function replyError(interaction: AnyInteraction, ctx: Ctx | null, err: unknown): Promise<void> {
  let text: string;
  if (err instanceof ActionError && ctx) text = ctx.t(err.key, err.vars);
  else {
    console.error("Fehler in Interaktion:", err);
    text = ctx ? ctx.t("common.error") : "Error";
  }
  await replyText(interaction, text).catch(() => {});
}

/** Prüft das Verwaltungsrecht. Antwortet selbst, wenn es fehlt. */
export async function requireAdmin(app: App, interaction: AnyInteraction, ctx: Ctx, member: GuildMember): Promise<boolean> {
  if (await memberIsAdmin(app, interaction, member)) return true;
  await replyText(interaction, ctx.t("common.no_permission", { role: ADMIN_ROLE_NAME }));
  return false;
}

/** Gemeinsamer Ablauf für Verwaltungsbefehle: Kontext bauen, antworten lassen (deferred), Recht prüfen, Fehler übersetzen. */
export async function withAdmin(
  app: App,
  interaction: AnyInteraction,
  fn: (ctx: Ctx, member: GuildMember) => Promise<void>,
  opts: { defer?: boolean } = {}
): Promise<void> {
  const c = await ctxFrom(app, interaction);
  if (!c) {
    if (!interaction.replied && !interaction.deferred) await interaction.reply({ content: "Server only.", flags: EPHEMERAL });
    return;
  }
  try {
    if (opts.defer !== false && !interaction.deferred && !interaction.replied && !interaction.isModalSubmit() && !interaction.isMessageComponent()) {
      await interaction.deferReply({ flags: EPHEMERAL });
    }
    if (!(await requireAdmin(app, interaction, c.ctx, c.member))) return;
    await fn(c.ctx, c.member);
  } catch (err) {
    await replyError(interaction, c.ctx, err);
  }
}

/** Wie withAdmin, aber ohne Rechteprüfung (Befehle für alle Mitglieder). `ephemeral: false` macht die Antwort öffentlich. */
export async function withMember(
  app: App,
  interaction: AnyInteraction,
  fn: (ctx: Ctx, member: GuildMember) => Promise<void>,
  opts: { defer?: boolean; ephemeral?: boolean } = {}
): Promise<void> {
  const c = await ctxFrom(app, interaction);
  if (!c) {
    if (!interaction.replied && !interaction.deferred) await interaction.reply({ content: "Server only.", flags: EPHEMERAL });
    return;
  }
  try {
    if (opts.defer !== false && !interaction.deferred && !interaction.replied && !interaction.isModalSubmit() && !interaction.isMessageComponent()) {
      await interaction.deferReply(opts.ephemeral === false ? {} : { flags: EPHEMERAL });
    }
    await fn(c.ctx, c.member);
  } catch (err) {
    await replyError(interaction, c.ctx, err);
  }
}
