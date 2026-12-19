import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import type { MessageKey } from "@zdc/shared";
import type { App } from "../app.js";
import { userdataDelete, userdataExport, userdataSearch } from "../actions/userdata.js";
import { execute } from "../core/action.js";
import { putPending, takePending } from "../core/pending.js";
import { replyText, respond, withAdmin } from "../core/discord.js";
import type { ComponentHandler, ComponentInteraction } from "../core/interactions.js";

const NS = "usr";
const loc = (de: string, en: string) => ({ "en-US": en, "en-GB": en, de });
const memberOpt = (o: import("discord.js").SlashCommandUserOption) =>
  o.setName("mitglied").setNameLocalizations({ "en-US": "member", "en-GB": "member" }).setDescription("Das Mitglied (auch nach dem Verlassen des Servers)").setDescriptionLocalizations(loc("Das Mitglied (auch nach dem Verlassen des Servers)", "The member (also after leaving the server)")).setRequired(true);

export const data = new SlashCommandBuilder()
  .setName("nutzerdaten")
  .setNameLocalizations({ "en-US": "userdata", "en-GB": "userdata" })
  .setDescription("Datenschutz: gespeicherte Daten suchen, exportieren, löschen.")
  .setDescriptionLocalizations(loc("Datenschutz: gespeicherte Daten suchen, exportieren, löschen.", "Privacy: find, export and delete stored data."))
  .addSubcommand((s) => s.setName("suchen").setNameLocalizations({ "en-US": "search", "en-GB": "search" }).setDescription("Anzeigen, was zu einem Mitglied gespeichert ist").setDescriptionLocalizations(loc("Anzeigen, was zu einem Mitglied gespeichert ist", "Show what is stored about a member")).addUserOption(memberOpt))
  .addSubcommand((s) => s.setName("exportieren").setNameLocalizations({ "en-US": "export", "en-GB": "export" }).setDescription("Alle Daten eines Mitglieds als JSON exportieren").setDescriptionLocalizations(loc("Alle Daten eines Mitglieds als JSON exportieren", "Export all data of a member as JSON")).addUserOption(memberOpt))
  .addSubcommand((s) => s.setName("loeschen").setNameLocalizations({ "en-US": "delete", "en-GB": "delete" }).setDescription("Daten eines Mitglieds löschen und anonymisieren (mit Bestätigung)").setDescriptionLocalizations(loc("Daten eines Mitglieds löschen und anonymisieren (mit Bestätigung)", "Delete and anonymize a member's data (with confirmation)")).addUserOption(memberOpt));

export async function executeCommand(interaction: ChatInputCommandInteraction, app: App): Promise<void> {
  const sub = interaction.options.getSubcommand();
  await withAdmin(app, interaction, async (ctx) => {
    const user = interaction.options.getUser("mitglied", true);
    const mention = `<@${user.id}>`;
    if (sub === "suchen") {
      const r = await execute(userdataSearch, ctx, { userId: user.id });
      const lines = Object.entries(r.counts).map(([k, n]) => ctx.t("data.search_line", { label: ctx.t(`data.label.${k}` as MessageKey), count: n }));
      return respond(interaction, { embeds: [new EmbedBuilder().setTitle(ctx.t("data.search_title", { user: user.username })).setDescription(lines.join("\n")).setColor(0x99aab5)] });
    }
    if (sub === "exportieren") {
      const r = await execute(userdataExport, ctx, { userId: user.id });
      return respond(interaction, { content: ctx.t("data.exported", { user: mention }), files: [new AttachmentBuilder(Buffer.from(r.json, "utf8"), { name: `nutzerdaten-${user.id}.json` })] });
    }
    const nonce = putPending({ actor: ctx.actorId, userId: user.id });
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`${NS}:del:${nonce}`).setLabel(ctx.t("common.confirm")).setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`${NS}:no:${nonce}`).setLabel(ctx.t("common.cancel")).setStyle(ButtonStyle.Secondary)
    );
    return respond(interaction, { content: ctx.t("data.delete_confirm", { user: mention }), components: [row], allowedMentions: { parse: [] } });
  });
}

export const handler: ComponentHandler = {
  namespace: NS,
  async component(interaction: ComponentInteraction, parts, app) {
    if (!interaction.isButton()) return;
    const [kind, nonce] = parts;
    await withAdmin(
      app,
      interaction,
      async (ctx) => {
        const p = takePending<{ actor: string; userId: string }>(nonce ?? "");
        if (!p) return void (await interaction.update({ content: ctx.t("common.expired"), components: [] }));
        if (p.actor !== ctx.actorId) return void (await replyText(interaction, ctx.t("common.not_yours")));
        if (kind === "no") return void (await interaction.update({ content: ctx.t("common.cancelled"), components: [] }));
        await interaction.deferUpdate();
        const r = await execute(userdataDelete, ctx, { userId: p.userId });
        await interaction.editReply({ content: ctx.t("data.deleted", { user: `<@${p.userId}>`, pseudonym: r.pseudonym }), components: [] });
      },
      { defer: false }
    );
  }
};
