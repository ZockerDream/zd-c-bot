import { EmbedBuilder, SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import type { MessageKey } from "@zdc/shared";
import type { App } from "../app.js";
import { autoroleAdd, autoroleList, autoroleRemove } from "../actions/automod.js";
import { execute } from "../core/action.js";
import { replyText, respond, withAdmin } from "../core/discord.js";

const loc = (de: string, en: string) => ({ "en-US": en, "en-GB": en, de });

export const data = new SlashCommandBuilder()
  .setName("autorollen")
  .setDescription("Rollen automatisch vergeben: beim Beitritt oder per Reaktion.")
  .setDescriptionLocalizations(loc("Rollen automatisch vergeben: beim Beitritt oder per Reaktion.", "Assign roles automatically: on join or by reaction."))
  .addSubcommand((s) =>
    s.setName("hinzufuegen").setNameLocalizations({ "en-US": "add", "en-GB": "add" }).setDescription("Auto-Rolle anlegen").setDescriptionLocalizations(loc("Auto-Rolle anlegen", "Create an auto role"))
      .addStringOption((o) => o.setName("ausloeser").setNameLocalizations({ "en-US": "trigger", "en-GB": "trigger" }).setDescription("Wann?").setDescriptionLocalizations(loc("Wann?", "When?")).setRequired(true).addChoices({ name: "join", value: "join" }, { name: "reaction", value: "reaction" }))
      .addRoleOption((o) => o.setName("rolle").setNameLocalizations({ "en-US": "role", "en-GB": "role" }).setDescription("Rolle").setDescriptionLocalizations(loc("Rolle", "Role")).setRequired(true))
      .addStringOption((o) => o.setName("nachricht").setNameLocalizations({ "en-US": "message", "en-GB": "message" }).setDescription("Nachrichten-ID (nur Reaktion)").setDescriptionLocalizations(loc("Nachrichten-ID (nur Reaktion)", "Message ID (reaction only)")))
      .addStringOption((o) => o.setName("emoji").setDescription("Emoji (nur Reaktion)").setDescriptionLocalizations(loc("Emoji (nur Reaktion)", "Emoji (reaction only)")).setMaxLength(100))
  )
  .addSubcommand((s) =>
    s.setName("entfernen").setNameLocalizations({ "en-US": "remove", "en-GB": "remove" }).setDescription("Auto-Rolle entfernen").setDescriptionLocalizations(loc("Auto-Rolle entfernen", "Remove an auto role"))
      .addIntegerOption((o) => o.setName("nummer").setNameLocalizations({ "en-US": "number", "en-GB": "number" }).setDescription("Nummer aus der Liste").setDescriptionLocalizations(loc("Nummer aus der Liste", "Number from the list")).setRequired(true).setMinValue(1))
  )
  .addSubcommand((s) => s.setName("liste").setNameLocalizations({ "en-US": "list", "en-GB": "list" }).setDescription("Alle Auto-Rollen").setDescriptionLocalizations(loc("Alle Auto-Rollen", "All auto roles")));

export async function executeCommand(interaction: ChatInputCommandInteraction, app: App): Promise<void> {
  const sub = interaction.options.getSubcommand();
  await withAdmin(app, interaction, async (ctx) => {
    if (sub === "hinzufuegen") {
      const trigger = interaction.options.getString("ausloeser", true) as "join" | "reaction";
      const role = interaction.options.getRole("rolle", true);
      const r = await execute(autoroleAdd, ctx, { trigger, roleId: role.id, messageId: interaction.options.getString("nachricht") ?? undefined, emoji: interaction.options.getString("emoji") ?? undefined });
      return replyText(interaction, ctx.t("autorole.added", { id: r.id, role: `<@&${role.id}>`, trigger: ctx.t(`autorole.trigger.${trigger}` as MessageKey) }));
    }
    if (sub === "entfernen") {
      const id = interaction.options.getInteger("nummer", true);
      await execute(autoroleRemove, ctx, { id });
      return replyText(interaction, ctx.t("autorole.removed", { id }));
    }
    const r = await execute(autoroleList, ctx, {});
    const lines = r.rows.map((x) => (x.trigger === "join" ? ctx.t("autorole.line_join", { id: x.id, role: `<@&${x.roleId}>` }) : ctx.t("autorole.line_reaction", { id: x.id, emoji: x.emoji ?? "?", message: x.messageId ?? "?", role: `<@&${x.roleId}>` })));
    return respond(interaction, { embeds: [new EmbedBuilder().setTitle(ctx.t("autorole.list_title")).setDescription(lines.join("\n") || ctx.t("common.none")).setColor(0x5865f2)] });
  });
}
