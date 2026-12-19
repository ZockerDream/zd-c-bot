import { EmbedBuilder, SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import type { MessageKey } from "@zdc/shared";
import type { App } from "../app.js";
import { AUTOMOD_TYPES, STEP_ACTIONS, automodListEdit, automodOverview, automodRuleSet, automodStepRemove, automodStepSet, type Step } from "../actions/automod.js";
import { execute } from "../core/action.js";
import { getSetting } from "../core/settings-store.js";
import { replyText, respond, withAdmin } from "../core/discord.js";

const loc = (de: string, en: string) => ({ "en-US": en, "en-GB": en, de });
const typeOpt = (o: import("discord.js").SlashCommandStringOption, only?: readonly string[]) =>
  o.setName("typ").setNameLocalizations({ "en-US": "type", "en-GB": "type" }).setDescription("Regel").setDescriptionLocalizations(loc("Regel", "Rule")).setRequired(true).addChoices(...(only ?? AUTOMOD_TYPES).map((t) => ({ name: t, value: t })));
const afterOpt = (o: import("discord.js").SlashCommandIntegerOption) =>
  o.setName("nach").setNameLocalizations({ "en-US": "after", "en-GB": "after" }).setDescription("Ab wie vielen Verstößen in 24 Stunden").setDescriptionLocalizations(loc("Ab wie vielen Verstößen in 24 Stunden", "From how many offenses within 24 hours")).setRequired(true).setMinValue(1).setMaxValue(50);

export const data = new SlashCommandBuilder()
  .setName("automod")
  .setDescription("Auto-Mod: Regeln, Listen und Strafen-Stufen.")
  .setDescriptionLocalizations(loc("Auto-Mod: Regeln, Listen und Strafen-Stufen.", "Auto-mod: rules, lists and punishment steps."))
  .addSubcommand((s) => s.setName("anzeigen").setNameLocalizations({ "en-US": "show", "en-GB": "show" }).setDescription("Alle Regeln anzeigen").setDescriptionLocalizations(loc("Alle Regeln anzeigen", "Show all rules")))
  .addSubcommand((s) =>
    s.setName("regel").setNameLocalizations({ "en-US": "rule", "en-GB": "rule" }).setDescription("Regel ein-/ausschalten und Grenzwerte setzen").setDescriptionLocalizations(loc("Regel ein-/ausschalten und Grenzwerte setzen", "Switch a rule on/off and set limits"))
      .addStringOption((o) => typeOpt(o))
      .addBooleanOption((o) => o.setName("aktiv").setNameLocalizations({ "en-US": "enabled", "en-GB": "enabled" }).setDescription("Regel aktiv?").setDescriptionLocalizations(loc("Regel aktiv?", "Rule enabled?")))
      .addIntegerOption((o) => o.setName("limit").setDescription("Grenzwert (Nachrichten, Erwähnungen oder Beitritte)").setDescriptionLocalizations(loc("Grenzwert (Nachrichten, Erwähnungen oder Beitritte)", "Limit (messages, mentions or joins)")).setMinValue(1).setMaxValue(100))
      .addIntegerOption((o) => o.setName("sekunden").setNameLocalizations({ "en-US": "seconds", "en-GB": "seconds" }).setDescription("Zeitfenster in Sekunden (Spam, Raid)").setDescriptionLocalizations(loc("Zeitfenster in Sekunden (Spam, Raid)", "Time window in seconds (spam, raid)")).setMinValue(0).setMaxValue(3600))
  )
  .addSubcommand((s) =>
    s.setName("liste").setNameLocalizations({ "en-US": "list", "en-GB": "list" }).setDescription("Wörter oder erlaubte Domains pflegen").setDescriptionLocalizations(loc("Wörter oder erlaubte Domains pflegen", "Maintain words or allowed domains"))
      .addStringOption((o) => typeOpt(o, ["words", "links"]))
      .addStringOption((o) => o.setName("aktion").setNameLocalizations({ "en-US": "operation", "en-GB": "operation" }).setDescription("Hinzufügen oder entfernen").setDescriptionLocalizations(loc("Hinzufügen oder entfernen", "Add or remove")).setRequired(true).addChoices({ name: "add", value: "add" }, { name: "remove", value: "remove" }))
      .addStringOption((o) => o.setName("wert").setNameLocalizations({ "en-US": "value", "en-GB": "value" }).setDescription("Wort oder Domain (z. B. youtube.com)").setDescriptionLocalizations(loc("Wort oder Domain (z. B. youtube.com)", "Word or domain (e.g. youtube.com)")).setRequired(true).setMaxLength(100))
  )
  .addSubcommand((s) =>
    s.setName("stufe").setNameLocalizations({ "en-US": "step", "en-GB": "step" }).setDescription("Strafen-Stufe anlegen oder ändern").setDescriptionLocalizations(loc("Strafen-Stufe anlegen oder ändern", "Create or change a punishment step"))
      .addStringOption((o) => typeOpt(o))
      .addIntegerOption(afterOpt)
      .addStringOption((o) => o.setName("aktion").setNameLocalizations({ "en-US": "action", "en-GB": "action" }).setDescription("Strafe").setDescriptionLocalizations(loc("Strafe", "Punishment")).setRequired(true).addChoices(...STEP_ACTIONS.map((a) => ({ name: a, value: a }))))
      .addIntegerOption((o) => o.setName("sekunden").setNameLocalizations({ "en-US": "seconds", "en-GB": "seconds" }).setDescription("Dauer in Sekunden (nur Timeout)").setDescriptionLocalizations(loc("Dauer in Sekunden (nur Timeout)", "Duration in seconds (timeout only)")).setMinValue(60).setMaxValue(28 * 86400))
  )
  .addSubcommand((s) =>
    s.setName("stufe-entfernen").setNameLocalizations({ "en-US": "step-remove", "en-GB": "step-remove" }).setDescription("Strafen-Stufe entfernen").setDescriptionLocalizations(loc("Strafen-Stufe entfernen", "Remove a punishment step"))
      .addStringOption((o) => typeOpt(o))
      .addIntegerOption(afterOpt)
  );

export function stepText(ctx: { t: (k: MessageKey, v?: Record<string, string | number>) => string }, s: Step): string {
  return `${s.after}× → ${ctx.t(`automod.action.${s.action}` as MessageKey)}${s.seconds ? ` (${s.seconds}s)` : ""}`;
}

export async function executeCommand(interaction: ChatInputCommandInteraction, app: App): Promise<void> {
  const sub = interaction.options.getSubcommand();
  await withAdmin(app, interaction, async (ctx) => {
    const type = interaction.options.getString("typ") as (typeof AUTOMOD_TYPES)[number] | null;
    const typeName = type ? ctx.t(`automod.type.${type}` as MessageKey) : "";
    if (sub === "anzeigen") {
      const r = await execute(automodOverview, ctx, {});
      const lines = r.rules.map((x) => {
        const extra = x.config.list.length ? ctx.t("automod.overview_list", { list: x.config.list.slice(0, 10).join(", ") + (x.config.list.length > 10 ? " …" : "") }) : "";
        const head = ctx.t("automod.overview_line", { type: ctx.t(`automod.type.${x.type}` as MessageKey), state: ctx.t(x.enabled ? "automod.state_on" : "automod.state_off"), limit: x.config.limit, seconds: x.config.seconds, extra });
        const steps = x.config.steps.length ? ctx.t("automod.overview_steps", { steps: x.config.steps.map((s) => stepText(ctx, s)).join(", ") }) : ctx.t("automod.overview_no_steps");
        return `${head}\n${steps}`;
      });
      const globalOn = await getSetting<boolean>(app.db, ctx.guildId, "automod.enabled");
      const embed = new EmbedBuilder().setTitle(ctx.t("automod.overview_title")).setDescription(lines.join("\n\n") + (globalOn ? "" : `\n\n${ctx.t("automod.disabled_global")}`)).setColor(0xed4245);
      return respond(interaction, { embeds: [embed] });
    }
    if (sub === "regel") {
      const r = await execute(automodRuleSet, ctx, { type, enabled: interaction.options.getBoolean("aktiv") ?? undefined, limit: interaction.options.getInteger("limit") ?? undefined, seconds: interaction.options.getInteger("sekunden") ?? undefined });
      return replyText(interaction, ctx.t("automod.rule_saved", { type: typeName, state: ctx.t(r.enabled ? "automod.state_on" : "automod.state_off") }));
    }
    if (sub === "liste") {
      const r = await execute(automodListEdit, ctx, { type, op: interaction.options.getString("aktion", true), value: interaction.options.getString("wert", true) });
      return replyText(interaction, ctx.t("automod.list_edited", { type: typeName, count: r.count }));
    }
    if (sub === "stufe") {
      const action = interaction.options.getString("aktion", true);
      const after = interaction.options.getInteger("nach", true);
      await execute(automodStepSet, ctx, { type, after, action, seconds: interaction.options.getInteger("sekunden") ?? undefined });
      return replyText(interaction, ctx.t("automod.step_saved", { type: typeName, after, action: ctx.t(`automod.action.${action}` as MessageKey) }));
    }
    if (sub === "stufe-entfernen") {
      const after = interaction.options.getInteger("nach", true);
      await execute(automodStepRemove, ctx, { type, after });
      return replyText(interaction, ctx.t("automod.step_removed", { type: typeName, after }));
    }
  });
}
