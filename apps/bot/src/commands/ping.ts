import { SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import { t } from "@zdc/shared";
import type { App } from "../app.js";
import { getLocale } from "../core/settings-store.js";
import { EPHEMERAL } from "../core/discord.js";

export const data = new SlashCommandBuilder()
  .setName("ping")
  .setDescription("Prüft, ob der Bot antwortet.")
  .setDescriptionLocalizations({ "en-US": "Checks whether the bot responds.", "en-GB": "Checks whether the bot responds." });

export async function execute(interaction: ChatInputCommandInteraction, app: App): Promise<void> {
  const locale = interaction.guildId ? await getLocale(app.db, interaction.guildId) : "de";
  await interaction.reply({ content: t(locale, "ping.pong"), flags: EPHEMERAL });
}
