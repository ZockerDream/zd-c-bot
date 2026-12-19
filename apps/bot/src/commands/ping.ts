import { SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";

export const data = new SlashCommandBuilder().setName("ping").setDescription("Prüft, ob der Bot antwortet.");

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  await interaction.reply({ content: "Pong.", ephemeral: true });
}
