import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import { t } from "@zdc/shared";
import type { App } from "../app.js";
import { modBan, modHistory, modKick, modLift, modTimeout, modWarn } from "../actions/moderation.js";
import { execute } from "../core/action.js";
import type { Ctx } from "../core/ctx.js";
import { formatDuration } from "../core/guild-utils.js";
import { putPending, takePending } from "../core/pending.js";
import { replyText, respond, withAdmin } from "../core/discord.js";
import type { ComponentHandler, ComponentInteraction } from "../core/interactions.js";

const NS = "mod";
const DURATIONS = [600, 3600, 86400, 604800] as const;

const loc = (de: string, en: string) => ({ "en-US": en, "en-GB": en, de });
const userOpt = (o: import("discord.js").SlashCommandUserOption) =>
  o.setName("mitglied").setNameLocalizations({ "en-US": "member", "en-GB": "member" }).setDescription("Mitglied").setDescriptionLocalizations(loc("Mitglied", "Member")).setRequired(true);
const reasonOpt = (o: import("discord.js").SlashCommandStringOption) =>
  o.setName("grund").setNameLocalizations({ "en-US": "reason", "en-GB": "reason" }).setDescription("Grund").setDescriptionLocalizations(loc("Grund", "Reason")).setMaxLength(400);

export const data = new SlashCommandBuilder()
  .setName("mod")
  .setDescription("Moderation: Warnen, Timeout, Kick, Bann.")
  .setDescriptionLocalizations(loc("Moderation: Warnen, Timeout, Kick, Bann.", "Moderation: warn, timeout, kick, ban."))
  .addSubcommand((s) => s.setName("warn").setDescription("Mitglied verwarnen").setDescriptionLocalizations(loc("Mitglied verwarnen", "Warn a member")).addUserOption(userOpt).addStringOption(reasonOpt))
  .addSubcommand((s) =>
    s
      .setName("timeout")
      .setDescription("Mitglied stummschalten (Timeout)")
      .setDescriptionLocalizations(loc("Mitglied stummschalten (Timeout)", "Time a member out"))
      .addUserOption(userOpt)
      .addIntegerOption((o) =>
        o
          .setName("dauer")
          .setNameLocalizations({ "en-US": "duration", "en-GB": "duration" })
          .setDescription("Dauer")
          .setDescriptionLocalizations(loc("Dauer", "Duration"))
          .setRequired(true)
          .addChoices(...DURATIONS.map((d) => ({ name: t("de", `mod.duration.${d}` as never), name_localizations: { "en-US": t("en", `mod.duration.${d}` as never) }, value: d })))
      )
      .addStringOption(reasonOpt)
  )
  .addSubcommand((s) => s.setName("kick").setDescription("Mitglied kicken").setDescriptionLocalizations(loc("Mitglied kicken", "Kick a member")).addUserOption(userOpt).addStringOption(reasonOpt))
  .addSubcommand((s) => s.setName("ban").setDescription("Mitglied bannen").setDescriptionLocalizations(loc("Mitglied bannen", "Ban a member")).addUserOption(userOpt).addStringOption(reasonOpt))
  .addSubcommand((s) =>
    s
      .setName("aufheben")
      .setNameLocalizations({ "en-US": "lift", "en-GB": "lift" })
      .setDescription("Timeout oder Bann aufheben")
      .setDescriptionLocalizations(loc("Timeout oder Bann aufheben", "Lift a timeout or ban"))
      .addUserOption(userOpt)
      .addStringOption(reasonOpt)
  )
  .addSubcommand((s) =>
    s
      .setName("verlauf")
      .setNameLocalizations({ "en-US": "history", "en-GB": "history" })
      .setDescription("Maßnahmen gegen ein Mitglied anzeigen")
      .setDescriptionLocalizations(loc("Maßnahmen gegen ein Mitglied anzeigen", "Show actions against a member"))
      .addUserOption(userOpt)
  );

interface Pending {
  type: "kick" | "ban";
  userId: string;
  reason?: string;
  actorId: string;
}

async function history(ctx: Ctx, userId: string) {
  const { rows } = await execute(modHistory, ctx, { userId });
  if (rows.length === 0) return { content: ctx.t("mod.history_empty", { user: `<@${userId}>` }) };
  const lines = rows.map((r) => {
    const when = `<t:${Math.floor(r.createdAt.getTime() / 1000)}:f>`;
    const dur = r.durationSeconds ? ` (${formatDuration(ctx, r.durationSeconds)})` : "";
    return `${when} · **${ctx.t(`mod.type.${r.type}` as never)}**${dur} · ${r.reason ?? ctx.t("mod.no_reason")}`;
  });
  const embed = new EmbedBuilder().setTitle(ctx.t("mod.history_title", { user: `<@${userId}>` })).setDescription(lines.join("\n").slice(0, 4000)).setColor(0x5865f2);
  return { embeds: [embed] };
}

export async function executeCommand(interaction: ChatInputCommandInteraction, app: App): Promise<void> {
  await withAdmin(app, interaction, async (ctx) => {
    const sub = interaction.options.getSubcommand();
    const user = interaction.options.getUser("mitglied", true);
    const reason = interaction.options.getString("grund") ?? undefined;
    const mention = `<@${user.id}>`;
    if (sub === "warn") {
      const r = await execute(modWarn, ctx, { userId: user.id, reason });
      return replyText(interaction, ctx.t("mod.warned", { user: mention, count: r.warnings }));
    }
    if (sub === "timeout") {
      const seconds = interaction.options.getInteger("dauer", true);
      await execute(modTimeout, ctx, { userId: user.id, durationSeconds: seconds, reason });
      return replyText(interaction, ctx.t("mod.timed_out", { user: mention, duration: formatDuration(ctx, seconds) }));
    }
    if (sub === "aufheben") {
      await execute(modLift, ctx, { userId: user.id, reason });
      return replyText(interaction, ctx.t("mod.lifted", { user: mention }));
    }
    if (sub === "verlauf") return respond(interaction, await history(ctx, user.id));
    // Kick und Bann brauchen eine Bestätigung.
    const nonce = putPending<Pending>({ type: sub as "kick" | "ban", userId: user.id, reason, actorId: ctx.actorId });
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`${NS}:ok:${nonce}`).setLabel(ctx.t("common.confirm")).setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`${NS}:no:${nonce}`).setLabel(ctx.t("common.cancel")).setStyle(ButtonStyle.Secondary)
    );
    await respond(interaction, { content: ctx.t(sub === "kick" ? "mod.confirm_kick" : "mod.confirm_ban", { user: mention }), components: [row] });
  });
}

export const handler: ComponentHandler = {
  namespace: NS,
  async component(interaction: ComponentInteraction, parts, app) {
    const [kind, nonce] = parts;
    if (!nonce || !interaction.isButton()) return;
    await withAdmin(
      app,
      interaction,
      async (ctx) => {
        const pending = takePending<Pending>(nonce);
        if (!pending) return void (await interaction.update({ content: ctx.t("common.expired"), components: [] }));
        if (pending.actorId !== interaction.user.id) return void (await replyText(interaction, ctx.t("common.not_yours")));
        if (kind === "no") return void (await interaction.update({ content: ctx.t("common.cancelled"), components: [] }));
        await interaction.deferUpdate();
        const action = pending.type === "kick" ? modKick : modBan;
        await execute(action, ctx, { userId: pending.userId, reason: pending.reason });
        await interaction.editReply({ content: ctx.t(pending.type === "kick" ? "mod.kicked" : "mod.banned", { user: `<@${pending.userId}>` }), components: [] });
      },
      { defer: false }
    );
  }
};
