import type { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";
import * as ping from "./ping.js";

export interface Command {
  data: Pick<SlashCommandBuilder, "name" | "toJSON">;
  execute(interaction: ChatInputCommandInteraction): Promise<void>;
}

// Neue Befehle hier eintragen. Konfigurationsbefehle (/einstellungen) kommen in commands/einstellungen/.
export const commands: Command[] = [ping];
