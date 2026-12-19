import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import type { App } from "../app.js";
import { logDelete, logExport, logList, type LogFilter } from "../actions/logs.js";
import { execute } from "../core/action.js";
import type { Ctx } from "../core/ctx.js";
import { putPending, takePending } from "../core/pending.js";
import { replyText, respond, withAdmin } from "../core/discord.js";
import type { ComponentHandler, ComponentInteraction } from "../core/interactions.js";

const NS = "log";
const loc = (de: string, en: string) => ({ "en-US": en, "en-GB": en, de });
const filterOptions = (s: import("discord.js").SlashCommandSubcommandBuilder) =>
  s
    .addStringOption((o) => o.setName("ereignis").setNameLocalizations({ "en-US": "event", "en-GB": "event" }).setDescription("Ereignis beginnt mit (z. B. moderation, bank, ticket)").setDescriptionLocalizations(loc("Ereignis beginnt mit (z. B. moderation, bank, ticket)", "Event starts with (e.g. moderation, bank, ticket)")).setMaxLength(30))
    .addUserOption((o) => o.setName("mitglied").setNameLocalizations({ "en-US": "member", "en-GB": "member" }).setDescription("Nur Einträge zu diesem Mitglied").setDescriptionLocalizations(loc("Nur Einträge zu diesem Mitglied", "Only entries about this member")))
    .addIntegerOption((o) => o.setName("tage").setNameLocalizations({ "en-US": "days", "en-GB": "days" }).setDescription("Nur die letzten X Tage").setDescriptionLocalizations(loc("Nur die letzten X Tage", "Only the last X days")).setMinValue(1).setMaxValue(3650));

export const data = new SlashCommandBuilder()
  .setName("log")
  .setDescription("Audit-Log ansehen, exportieren und löschen.")
  .setDescriptionLocalizations(loc("Audit-Log ansehen, exportieren und löschen.", "View, export and delete the audit log."))
  .addSubcommand((s) => filterOptions(s.setName("anzeigen").setNameLocalizations({ "en-US": "show", "en-GB": "show" }).setDescription("Einträge anzeigen").setDescriptionLocalizations(loc("Einträge anzeigen", "Show entries"))))
  .addSubcommand((s) => filterOptions(s.setName("exportieren").setNameLocalizations({ "en-US": "export", "en-GB": "export" }).setDescription("Einträge als JSON-Datei exportieren").setDescriptionLocalizations(loc("Einträge als JSON-Datei exportieren", "Export entries as a JSON file"))))
  .addSubcommand((s) =>
    s.setName("loeschen").setNameLocalizations({ "en-US": "delete", "en-GB": "delete" }).setDescription("Einträge manuell löschen (mit Bestätigung)").setDescriptionLocalizations(loc("Einträge manuell löschen (mit Bestätigung)", "Delete entries manually (with confirmation)"))
      .addIntegerOption((o) => o.setName("aelter_als_tage").setNameLocalizations({ "en-US": "older_than_days", "en-GB": "older_than_days" }).setDescription("Älter als X Tage. 0 = alle Einträge").setDescriptionLocalizations(loc("Älter als X Tage. 0 = alle Einträge", "Older than X days. 0 = all entries")).setRequired(true).setMinValue(0).setMaxValue(3650))
  );

const readFilter = (i: ChatInputCommandInteraction): LogFilter => ({
  eventPrefix: i.options.getString("ereignis") ?? undefined,
  userId: i.options.getUser("mitglied")?.id,
  sinceDays: i.options.getInteger("tage") ?? undefined
});

/** Filter passt in die customId der Seiten-Buttons: log:p:<seite>:<ereignis|->:<nutzer|->:<tage|->. */
const encode = (f: LogFilter) => [f.eventPrefix ? encodeURIComponent(f.eventPrefix) : "-", f.userId ?? "-", f.sinceDays ?? "-"].join(":");
function decode(parts: string[]): LogFilter {
  const [ev, user, days] = parts;
  return { eventPrefix: ev && ev !== "-" ? decodeURIComponent(ev) : undefined, userId: user && user !== "-" ? user : undefined, sinceDays: days && days !== "-" ? Number(days) : undefined };
}

async function page(ctx: Ctx, filter: LogFilter, pageNo: number) {
  const r = await execute(logList, ctx, { ...filter, page: pageNo });
  const lines = r.rows.map((x) =>
    ctx.t("log.line", {
      time: Math.floor(x.createdAt.getTime() / 1000),
      event: x.eventType,
      actor: x.actorId ? `<@${x.actorId}>` : ctx.t("log.actor_system"),
      target: x.targetId ? ctx.t("log.line_target", { target: x.targetType === "user" ? `<@${x.targetId}>` : `${x.targetType ?? ""} ${x.targetId}`.trim() }) : ""
    })
  );
  const embed = new EmbedBuilder().setTitle(ctx.t("log.title")).setDescription(lines.join("\n") || ctx.t("log.empty")).setFooter({ text: ctx.t("common.page", { page: r.page, pages: r.pages }) }).setColor(0x99aab5);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`${NS}:p:${r.page - 1}:${encode(filter)}`).setLabel(ctx.t("common.prev")).setStyle(ButtonStyle.Secondary).setDisabled(r.page <= 1),
    new ButtonBuilder().setCustomId(`${NS}:p:${r.page + 1}:${encode(filter)}`).setLabel(ctx.t("common.next")).setStyle(ButtonStyle.Secondary).setDisabled(r.page >= r.pages)
  );
  return { embeds: [embed], components: r.pages > 1 ? [row] : [] };
}

export async function executeCommand(interaction: ChatInputCommandInteraction, app: App): Promise<void> {
  const sub = interaction.options.getSubcommand();
  await withAdmin(app, interaction, async (ctx) => {
    if (sub === "anzeigen") return respond(interaction, await page(ctx, readFilter(interaction), 1));
    if (sub === "exportieren") {
      const r = await execute(logExport, ctx, readFilter(interaction));
      return respond(interaction, { content: ctx.t("log.exported", { count: r.count }), files: [new AttachmentBuilder(Buffer.from(r.json, "utf8"), { name: "audit-log.json" })] });
    }
    const days = interaction.options.getInteger("aelter_als_tage", true);
    const preview = await execute(logDelete, ctx, { olderThanDays: days, dryRun: true });
    if (preview.count === 0) return replyText(interaction, ctx.t("log.delete_nothing"));
    const nonce = putPending({ actor: ctx.actorId, days });
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`${NS}:del:${nonce}`).setLabel(ctx.t("common.confirm")).setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`${NS}:no:${nonce}`).setLabel(ctx.t("common.cancel")).setStyle(ButtonStyle.Secondary)
    );
    const scope = days === 0 ? ctx.t("log.delete_scope_all") : ctx.t("log.delete_scope_older", { days });
    return respond(interaction, { content: ctx.t("log.delete_confirm", { count: preview.count, scope }), components: [row] });
  });
}

export const handler: ComponentHandler = {
  namespace: NS,
  async component(interaction: ComponentInteraction, parts, app) {
    if (!interaction.isButton()) return;
    const [kind, ...rest] = parts;
    await withAdmin(
      app,
      interaction,
      async (ctx) => {
        if (kind === "p") {
          const pageNo = Math.max(1, Number(rest[0]) || 1);
          await interaction.update(await page(ctx, decode(rest.slice(1)), pageNo));
          return;
        }
        const p = takePending<{ actor: string; days: number }>(rest[0] ?? "");
        if (!p) return void (await interaction.update({ content: ctx.t("common.expired"), components: [] }));
        if (p.actor !== ctx.actorId) return void (await replyText(interaction, ctx.t("common.not_yours")));
        if (kind === "no") return void (await interaction.update({ content: ctx.t("common.cancelled"), components: [] }));
        await interaction.deferUpdate();
        const r = await execute(logDelete, ctx, { olderThanDays: p.days });
        await interaction.editReply({ content: ctx.t("log.deleted", { count: r.count }), components: [] });
      },
      { defer: false }
    );
  }
};
