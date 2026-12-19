import type {
  AnyComponentBuilder,
  AutocompleteInteraction,
  ButtonInteraction,
  ChatInputCommandInteraction,
  ModalSubmitInteraction,
  StringSelectMenuInteraction
} from "discord.js";
import type { App } from "../app.js";

/** Befehl mit Slash-Definition, Ausführung und optional Autocomplete. */
export interface Command {
  data: { name: string; toJSON(): unknown };
  execute(interaction: ChatInputCommandInteraction, app: App): Promise<void>;
  autocomplete?(interaction: AutocompleteInteraction, app: App): Promise<void>;
}

export type ComponentInteraction = ButtonInteraction | StringSelectMenuInteraction;

/**
 * Handler für Buttons, Auswahlmenüs und Modals. Die customId hat die Form `namespace:teil:teil…`
 * und trägt alle IDs, die der Handler braucht. Dadurch funktionieren Panels auch nach einem Neustart.
 */
export interface ComponentHandler {
  namespace: string;
  component?(interaction: ComponentInteraction, parts: string[], app: App): Promise<void>;
  modal?(interaction: ModalSubmitInteraction, parts: string[], app: App): Promise<void>;
}

export type Builder = AnyComponentBuilder;
