import {
  ActionRowBuilder,
  EmbedBuilder,
  ModalBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type ModalSubmitInteraction
} from "discord.js";
import { CATEGORIES, SETTINGS, findOption, formatSetting, t, type Category, type MessageKey } from "@zdc/shared";
import type { App } from "../app.js";
import { execute } from "../core/action.js";
import { settingsGet, settingsSet, settingsToggle } from "../actions/settings.js";
import { ctxFrom, EPHEMERAL, replyError, replyText, requireAdmin, respond, type AnyInteraction } from "../core/discord.js";
import type { ComponentHandler, ComponentInteraction } from "../core/interactions.js";
import type { Ctx } from "../core/ctx.js";
import { getLocale, getSetting } from "../core/settings-store.js";

const NS = "set";

export const data = new SlashCommandBuilder()
  .setName("einstellungen")
  .setNameLocalizations({ "en-US": "settings", "en-GB": "settings" })
  .setDescription("Einstellungen des Bots ansehen und ändern.")
  .setDescriptionLocalizations({ "en-US": "View and change the bot settings.", "en-GB": "View and change the bot settings." })
  .setDefaultMemberPermissions(null)
  .addStringOption((o) =>
    o
      .setName("kategorie")
      .setNameLocalizations({ "en-US": "category", "en-GB": "category" })
      .setDescription("Kategorie der Einstellung")
      .setDescriptionLocalizations({ "en-US": "Settings category", "en-GB": "Settings category" })
      .addChoices(
        ...CATEGORIES.map((c) => ({
          name: t("de", `cat.${c}` as MessageKey),
          name_localizations: { "en-US": t("en", `cat.${c}` as MessageKey), "en-GB": t("en", `cat.${c}` as MessageKey) },
          value: c
        }))
      )
  )
  .addStringOption((o) =>
    o
      .setName("option")
      .setNameLocalizations({ "en-US": "option", "en-GB": "option" })
      .setDescription("Option der Kategorie")
      .setDescriptionLocalizations({ "en-US": "Option of the category", "en-GB": "Option of the category" })
      .setAutocomplete(true)
  )
  .addStringOption((o) =>
    o
      .setName("wert")
      .setNameLocalizations({ "en-US": "value", "en-GB": "value" })
      .setDescription("Neuer Wert (leer lassen, um den aktuellen Wert zu sehen)")
      .setDescriptionLocalizations({ "en-US": "New value (leave empty to see the current one)", "en-GB": "New value (leave empty to see the current one)" })
      .setAutocomplete(true)
  );

const label = (ctx: Pick<Ctx, "t">, optName: string) => ctx.t(`opt.${optName}` as MessageKey);

async function panel(ctx: Ctx, category: Category | null) {
  const embed = new EmbedBuilder().setTitle(ctx.t("settings.title")).setColor(0x5865f2);
  const rows: ActionRowBuilder<StringSelectMenuBuilder>[] = [];
  rows.push(
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`${NS}:cat`)
        .setPlaceholder(ctx.t("settings.pick_category"))
        .addOptions(CATEGORIES.map((c) => ({ label: ctx.t(`cat.${c}` as MessageKey), value: c, default: c === category })))
    )
  );
  if (category) {
    embed.setTitle(ctx.t("settings.category_title", { category: ctx.t(`cat.${category}` as MessageKey) }));
    const lines: string[] = [];
    for (const o of SETTINGS[category]) {
      const value = await getSetting<unknown>(ctx.db, ctx.guildId, o.key);
      lines.push(`**${label(ctx, o.name)}**\n${formatSetting(o, value)}`);
    }
    embed.setDescription(lines.join("\n\n"));
    rows.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`${NS}:opt:${category}`)
          .setPlaceholder(ctx.t("settings.edit"))
          .addOptions(SETTINGS[category].map((o) => ({ label: label(ctx, o.name).slice(0, 100), value: o.name })))
      )
    );
  } else {
    embed.setDescription(ctx.t("settings.pick_category"));
  }
  return { embeds: [embed], components: rows };
}

export async function execute_(interaction: ChatInputCommandInteraction, app: App): Promise<void> {
  const c = await ctxFrom(app, interaction);
  if (!c) return void (await interaction.reply({ content: t("de", "common.guild_only"), flags: EPHEMERAL }));
  const { ctx, member } = c;
  await interaction.deferReply({ flags: EPHEMERAL });
  try {
    if (!(await requireAdmin(app, interaction, ctx, member))) return;
    const category = interaction.options.getString("kategorie") as Category | null;
    const optionName = interaction.options.getString("option");
    const value = interaction.options.getString("wert");
    if (!category || !optionName) return void (await respond(interaction, await panel(ctx, category)));
    if (value === null) {
      const r = await execute(settingsGet, ctx, { category, option: optionName });
      return void (await replyText(interaction, ctx.t("settings.value", { option: label(ctx, optionName), value: r.text })));
    }
    const r = await execute(settingsSet, ctx, { category, option: optionName, value });
    await replyText(interaction, ctx.t("settings.set", { option: label(ctx, optionName), value: r.text }));
  } catch (err) {
    await replyError(interaction, ctx, err);
  }
}

export async function autocomplete(interaction: AutocompleteInteraction, app: App): Promise<void> {
  if (!interaction.guildId) return void (await interaction.respond([]));
  const locale = await getLocale(app.db, interaction.guildId);
  const focused = interaction.options.getFocused(true);
  const category = interaction.options.getString("kategorie");
  const q = String(focused.value).toLowerCase();
  if (focused.name === "option") {
    const list = category ? (SETTINGS as Record<string, (typeof SETTINGS)["allgemein"]>)[category] ?? [] : Object.values(SETTINGS).flat();
    const choices = list
      .map((o) => ({ name: t(locale, `opt.${o.name}` as MessageKey), value: o.name }))
      .filter((c) => c.name.toLowerCase().includes(q) || c.value.includes(q))
      .slice(0, 25);
    return void (await interaction.respond(choices));
  }
  const o = category ? findOption(category, interaction.options.getString("option") ?? "") : undefined;
  let choices: string[] = [];
  if (o?.type === "boolean") choices = locale === "en" ? ["yes", "no"] : ["ja", "nein"];
  else if (o?.type === "enum") choices = [...(o.values ?? [])];
  await interaction.respond(choices.filter((c) => c.includes(q)).slice(0, 25).map((c) => ({ name: c, value: c })));
}

export const handler: ComponentHandler = {
  namespace: NS,
  async component(interaction: ComponentInteraction, parts, app) {
    const c = await ctxFrom(app, interaction);
    if (!c) return;
    const { ctx, member } = c;
    try {
      if (!(await requireAdmin(app, interaction, ctx, member))) return;
      if (!interaction.isStringSelectMenu()) return;
      const [kind, cat] = parts;
      const picked = interaction.values[0];
      if (kind === "cat" && picked) {
        return void (await interaction.update(await panel(ctx, picked as Category)));
      }
      if (kind === "opt" && cat && picked) {
        const o = findOption(cat, picked);
        if (!o) return;
        if (o.type === "boolean") {
          await execute(settingsToggle, ctx, { category: cat, option: picked });
          return void (await interaction.update(await panel(ctx, cat as Category)));
        }
        const modal = new ModalBuilder()
          .setCustomId(`${NS}:modal:${cat}:${picked}`)
          .setTitle(ctx.t("settings.edit_title", { option: label(ctx, picked) }).slice(0, 45))
          .addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(
              new TextInputBuilder().setCustomId("v").setLabel(ctx.t("settings.edit_label")).setStyle(TextInputStyle.Short).setRequired(false)
            )
          );
        await interaction.showModal(modal);
      }
    } catch (err) {
      await replyError(interaction, ctx, err);
    }
  },
  async modal(interaction: ModalSubmitInteraction, parts, app) {
    const c = await ctxFrom(app, interaction);
    if (!c) return;
    const { ctx, member } = c;
    try {
      if (!(await requireAdmin(app, interaction, ctx, member))) return;
      const [, cat, optionName] = parts;
      if (!cat || !optionName) return;
      await execute(settingsSet, ctx, { category: cat, option: optionName, value: interaction.fields.getTextInputValue("v") });
      if (interaction.isFromMessage()) await interaction.update(await panel(ctx, cat as Category));
      else await replyText(interaction, ctx.t("settings.set", { option: label(ctx, optionName), value: "" }));
    } catch (err) {
      await replyError(interaction, ctx, err);
    }
  }
};

export type { AnyInteraction };
