import {
  ActionRowBuilder,
  AutocompleteInteraction,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  SlashCommandBuilder,
  type ChatInputCommandInteraction
} from "discord.js";
import type { App } from "../app.js";
import {
  TICKET_PRIORITIES,
  listCategories,
  ticketAddUser,
  ticketCategoryAdd,
  ticketCategoryList,
  ticketCategoryRemove,
  ticketClaim,
  ticketClose,
  ticketIdForChannel,
  ticketList,
  ticketOpen,
  ticketPanel,
  ticketPriority
} from "../actions/tickets.js";
import { ActionError, execute } from "../core/action.js";
import type { Ctx } from "../core/ctx.js";
import { ctxFrom, replyText, respond, withAdmin, withMember } from "../core/discord.js";
import type { ComponentHandler, ComponentInteraction } from "../core/interactions.js";
import type { MessageKey } from "@zdc/shared";

const NS = "tkt";
const loc = (de: string, en: string) => ({ "en-US": en, "en-GB": en, de });

const ticketOpt = (o: import("discord.js").SlashCommandIntegerOption) =>
  o.setName("nummer").setNameLocalizations({ "en-US": "number", "en-GB": "number" }).setDescription("Ticket-Nummer (im Ticket-Kanal nicht nötig)").setDescriptionLocalizations(loc("Ticket-Nummer (im Ticket-Kanal nicht nötig)", "Ticket number (not needed inside the ticket channel)")).setMinValue(1);

export const data = new SlashCommandBuilder()
  .setName("ticket")
  .setDescription("Tickets öffnen und verwalten.")
  .setDescriptionLocalizations(loc("Tickets öffnen und verwalten.", "Open and manage tickets."))
  .addSubcommand((s) =>
    s.setName("oeffnen").setNameLocalizations({ "en-US": "open", "en-GB": "open" }).setDescription("Neues Ticket öffnen").setDescriptionLocalizations(loc("Neues Ticket öffnen", "Open a new ticket"))
      .addStringOption((o) => o.setName("kategorie").setNameLocalizations({ "en-US": "category", "en-GB": "category" }).setDescription("Kategorie").setDescriptionLocalizations(loc("Kategorie", "Category")).setRequired(true).setAutocomplete(true))
      .addStringOption((o) => o.setName("betreff").setNameLocalizations({ "en-US": "subject", "en-GB": "subject" }).setDescription("Kurzer Betreff").setDescriptionLocalizations(loc("Kurzer Betreff", "Short subject")).setMaxLength(200))
  )
  .addSubcommand((s) => s.setName("schliessen").setNameLocalizations({ "en-US": "close", "en-GB": "close" }).setDescription("Ticket schließen").setDescriptionLocalizations(loc("Ticket schließen", "Close a ticket")).addIntegerOption(ticketOpt))
  .addSubcommand((s) => s.setName("uebernehmen").setNameLocalizations({ "en-US": "claim", "en-GB": "claim" }).setDescription("Ticket übernehmen").setDescriptionLocalizations(loc("Ticket übernehmen", "Claim a ticket")).addIntegerOption(ticketOpt))
  .addSubcommand((s) =>
    s.setName("prioritaet").setNameLocalizations({ "en-US": "priority", "en-GB": "priority" }).setDescription("Priorität setzen").setDescriptionLocalizations(loc("Priorität setzen", "Set the priority"))
      .addStringOption((o) => o.setName("stufe").setNameLocalizations({ "en-US": "level", "en-GB": "level" }).setDescription("Priorität").setDescriptionLocalizations(loc("Priorität", "Priority")).setRequired(true).addChoices(...TICKET_PRIORITIES.map((p) => ({ name: p, value: p }))))
      .addIntegerOption(ticketOpt)
  )
  .addSubcommand((s) =>
    s.setName("hinzufuegen").setNameLocalizations({ "en-US": "add", "en-GB": "add" }).setDescription("Mitglied zum Ticket hinzufügen").setDescriptionLocalizations(loc("Mitglied zum Ticket hinzufügen", "Add a member to the ticket"))
      .addUserOption((o) => o.setName("mitglied").setNameLocalizations({ "en-US": "member", "en-GB": "member" }).setDescription("Mitglied").setDescriptionLocalizations(loc("Mitglied", "Member")).setRequired(true))
      .addIntegerOption(ticketOpt)
  )
  .addSubcommand((s) =>
    s.setName("liste").setNameLocalizations({ "en-US": "list", "en-GB": "list" }).setDescription("Tickets auflisten (Verwaltung)").setDescriptionLocalizations(loc("Tickets auflisten (Verwaltung)", "List tickets (admins)"))
      .addStringOption((o) => o.setName("status").setDescription("Status").setDescriptionLocalizations(loc("Status", "Status")).addChoices({ name: "open", value: "open" }, { name: "closed", value: "closed" }))
  )
  .addSubcommand((s) =>
    s.setName("panel").setDescription("Ticket-Panel posten (Verwaltung)").setDescriptionLocalizations(loc("Ticket-Panel posten (Verwaltung)", "Post the ticket panel (admins)"))
      .addChannelOption((o) => o.setName("kanal").setNameLocalizations({ "en-US": "channel", "en-GB": "channel" }).setDescription("Kanal, sonst Einstellung panel_kanal").setDescriptionLocalizations(loc("Kanal, sonst Einstellung panel_kanal", "Channel, otherwise the panel_kanal setting")).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
  )
  .addSubcommand((s) =>
    s.setName("kategorie-anlegen").setNameLocalizations({ "en-US": "category-add", "en-GB": "category-add" }).setDescription("Kategorie mit Support-Gruppe anlegen (Verwaltung)").setDescriptionLocalizations(loc("Kategorie mit Support-Gruppe anlegen (Verwaltung)", "Create a category with a support group (admins)"))
      .addStringOption((o) => o.setName("name").setDescription("Name").setDescriptionLocalizations(loc("Name", "Name")).setRequired(true).setMaxLength(60))
      .addRoleOption((o) => o.setName("support").setDescription("Support-Rolle").setDescriptionLocalizations(loc("Support-Rolle", "Support role")))
  )
  .addSubcommand((s) =>
    s.setName("kategorie-entfernen").setNameLocalizations({ "en-US": "category-remove", "en-GB": "category-remove" }).setDescription("Kategorie entfernen (Verwaltung)").setDescriptionLocalizations(loc("Kategorie entfernen (Verwaltung)", "Remove a category (admins)"))
      .addStringOption((o) => o.setName("name").setDescription("Name").setDescriptionLocalizations(loc("Name", "Name")).setRequired(true).setAutocomplete(true))
  )
  .addSubcommand((s) => s.setName("kategorien").setNameLocalizations({ "en-US": "categories", "en-GB": "categories" }).setDescription("Kategorien auflisten (Verwaltung)").setDescriptionLocalizations(loc("Kategorien auflisten (Verwaltung)", "List categories (admins)")));

export function ticketButtons(ctx: Ctx, id: number): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`${NS}:claim:${id}`).setLabel(ctx.t("ticket.claim_button")).setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`${NS}:close:${id}`).setLabel(ctx.t("ticket.close_button")).setStyle(ButtonStyle.Danger)
  );
}

/** Öffnet das Ticket über die Aktion und postet die Begrüßung im neuen Kanal. */
async function openAndGreet(app: App, ctx: Ctx, categoryId: number, subject?: string): Promise<{ channelId: string }> {
  const r = await execute(ticketOpen, ctx, { categoryId, subject });
  const channel = await app.client.channels.fetch(r.channelId).catch(() => null);
  if (channel && channel.isTextBased() && "send" in channel) {
    const embed = new EmbedBuilder()
      .setTitle(ctx.t("ticket.welcome_title", { id: r.ticketId, category: r.categoryName }))
      .setDescription([ctx.t("ticket.welcome_text", { user: `<@${ctx.actorId}>` }), subject ? ctx.t("ticket.subject", { subject }) : null].filter(Boolean).join("\n\n"))
      .setColor(0x5865f2);
    await channel.send({ content: r.supportRoleId ? `<@&${r.supportRoleId}>` : undefined, embeds: [embed], components: [ticketButtons(ctx, r.ticketId)], allowedMentions: { roles: r.supportRoleId ? [r.supportRoleId] : [], users: [ctx.actorId] } });
  }
  return { channelId: r.channelId };
}

async function resolveTicketId(ctx: Ctx, interaction: ChatInputCommandInteraction): Promise<number> {
  const given = interaction.options.getInteger("nummer");
  if (given) return given;
  const id = interaction.channelId ? await ticketIdForChannel(ctx, interaction.channelId) : null;
  if (!id) throw new ActionError("ticket.not_in_ticket");
  return id;
}

export async function executeCommand(interaction: ChatInputCommandInteraction, app: App): Promise<void> {
  const sub = interaction.options.getSubcommand();
  const adminOnly = ["liste", "panel", "kategorie-anlegen", "kategorie-entfernen", "kategorien"].includes(sub);
  const run = async (ctx: Ctx): Promise<void> => {
    switch (sub) {
      case "oeffnen": {
        const cat = Number(interaction.options.getString("kategorie", true));
        const r = await openAndGreet(app, ctx, cat, interaction.options.getString("betreff") ?? undefined);
        return replyText(interaction, ctx.t("ticket.opened", { channel: r.channelId }));
      }
      case "schliessen": {
        const id = await resolveTicketId(ctx, interaction);
        await replyText(interaction, ctx.t("ticket.closing", { id }));
        await execute(ticketClose, ctx, { ticketId: id });
        return;
      }
      case "uebernehmen": {
        const id = await resolveTicketId(ctx, interaction);
        const r = await execute(ticketClaim, ctx, { ticketId: id });
        return replyText(interaction, ctx.t("ticket.claimed", { user: `<@${ctx.actorId}>` }) + (r.channelId ? ` (<#${r.channelId}>)` : ""));
      }
      case "prioritaet": {
        const id = await resolveTicketId(ctx, interaction);
        const level = interaction.options.getString("stufe", true) as (typeof TICKET_PRIORITIES)[number];
        await execute(ticketPriority, ctx, { ticketId: id, priority: level });
        return replyText(interaction, ctx.t("ticket.priority_set", { id, priority: ctx.t(`ticket.priority.${level}` as MessageKey) }));
      }
      case "hinzufuegen": {
        const id = await resolveTicketId(ctx, interaction);
        const user = interaction.options.getUser("mitglied", true);
        await execute(ticketAddUser, ctx, { ticketId: id, userId: user.id });
        return replyText(interaction, ctx.t("ticket.user_added", { user: `<@${user.id}>` }));
      }
      case "liste": {
        const status = (interaction.options.getString("status") ?? "open") as "open" | "closed";
        const r = await execute(ticketList, ctx, { status });
        const lines = r.rows.map((x) => ctx.t("ticket.list_line", { id: x.id, category: x.categoryName, user: x.openerUserId, priority: ctx.t(`ticket.priority.${x.priority as "low"}` as MessageKey), assignee: x.assigneeUserId ? ctx.t("ticket.list_assignee", { user: x.assigneeUserId }) : "" }));
        const embed = new EmbedBuilder().setTitle(ctx.t("ticket.list_title", { status: ctx.t(`ticket.status.${status}` as MessageKey) })).setDescription(lines.join("\n") || ctx.t("common.none")).setColor(0x5865f2);
        return respond(interaction, { embeds: [embed] });
      }
      case "panel": {
        const channel = interaction.options.getChannel("kanal");
        const r = await execute(ticketPanel, ctx, { channelId: channel?.id });
        return replyText(interaction, ctx.t("ticket.panel_posted", { channel: r.channelId }));
      }
      case "kategorie-anlegen": {
        const name = interaction.options.getString("name", true);
        await execute(ticketCategoryAdd, ctx, { name, supportRoleId: interaction.options.getRole("support")?.id });
        return replyText(interaction, ctx.t("ticket.category_added", { name }));
      }
      case "kategorie-entfernen": {
        const r = await execute(ticketCategoryRemove, ctx, { name: interaction.options.getString("name", true) });
        return replyText(interaction, ctx.t("ticket.category_removed", { name: r.name }));
      }
      case "kategorien": {
        const r = await execute(ticketCategoryList, ctx, {});
        const lines = r.categories.map((c) => ctx.t("ticket.category_line", { name: c.name, role: c.supportRoleId ? `<@&${c.supportRoleId}>` : ctx.t("ticket.no_support_role") }));
        return respond(interaction, { embeds: [new EmbedBuilder().setTitle(ctx.t("ticket.category_list_title")).setDescription(lines.join("\n") || ctx.t("common.none")).setColor(0x5865f2)] });
      }
    }
  };
  if (adminOnly) await withAdmin(app, interaction, run);
  else await withMember(app, interaction, run);
}

export async function autocomplete(interaction: AutocompleteInteraction, app: App): Promise<void> {
  if (!interaction.guildId) return void (await interaction.respond([]));
  const focused = interaction.options.getFocused(true);
  const c = await ctxFrom(app, interaction as never).catch(() => null);
  const ctx = c?.ctx;
  if (!ctx || (focused.name !== "kategorie" && focused.name !== "name")) return void (await interaction.respond([]));
  const cats = await listCategories(ctx);
  const q = focused.value.toLowerCase();
  const byId = focused.name === "kategorie";
  await interaction.respond(
    cats
      .filter((x) => x.name.toLowerCase().includes(q) && (byId || !x.systemKind))
      .slice(0, 25)
      .map((x) => ({ name: x.name, value: byId ? String(x.id) : x.name }))
  );
}

export const handler: ComponentHandler = {
  namespace: NS,
  async component(interaction: ComponentInteraction, parts, app) {
    const [kind, arg] = parts;
    if (kind === "open" && interaction.isStringSelectMenu()) {
      await withMember(app, interaction, async (ctx) => {
        await interaction.deferReply({ flags: 64 });
        const r = await openAndGreet(app, ctx, Number(interaction.values[0]));
        await interaction.editReply({ content: ctx.t("ticket.opened", { channel: r.channelId }) });
      }, { defer: false });
      return;
    }
    if (!interaction.isButton() || !arg) return;
    const ticketId = Number(arg);
    await withMember(app, interaction, async (ctx) => {
      if (kind === "claim") {
        await execute(ticketClaim, ctx, { ticketId });
        await interaction.reply({ content: ctx.t("ticket.claimed", { user: `<@${ctx.actorId}>` }), allowedMentions: { parse: [] } });
      } else if (kind === "close") {
        await interaction.reply({ content: ctx.t("ticket.closing", { id: ticketId }) });
        await execute(ticketClose, ctx, { ticketId });
      }
    }, { defer: false });
  }
};

