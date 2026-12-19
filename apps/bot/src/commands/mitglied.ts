import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import type { App } from "../app.js";
import { memberInfo, memberList, memberNick, memberRoleAdd, memberRoleRemove } from "../actions/members.js";
import { execute } from "../core/action.js";
import type { Ctx } from "../core/ctx.js";
import { respond, replyText, withAdmin } from "../core/discord.js";
import type { ComponentHandler, ComponentInteraction } from "../core/interactions.js";

const NS = "mem";
const loc = (de: string, en: string) => ({ "en-US": en, "en-GB": en, de });
const userOpt = (o: import("discord.js").SlashCommandUserOption) =>
  o.setName("mitglied").setNameLocalizations({ "en-US": "member", "en-GB": "member" }).setDescription("Mitglied").setDescriptionLocalizations(loc("Mitglied", "Member")).setRequired(true);
const roleOpt = (o: import("discord.js").SlashCommandRoleOption) =>
  o.setName("rolle").setNameLocalizations({ "en-US": "role", "en-GB": "role" }).setDescription("Rolle").setDescriptionLocalizations(loc("Rolle", "Role")).setRequired(true);

export const data = new SlashCommandBuilder()
  .setName("mitglied")
  .setNameLocalizations({ "en-US": "member", "en-GB": "member" })
  .setDescription("Mitglieder ansehen und verwalten.")
  .setDescriptionLocalizations(loc("Mitglieder ansehen und verwalten.", "View and manage members."))
  .addSubcommand((s) => s.setName("info").setDescription("Details zu einem Mitglied").setDescriptionLocalizations(loc("Details zu einem Mitglied", "Details about a member")).addUserOption(userOpt))
  .addSubcommand((s) =>
    s
      .setName("liste")
      .setNameLocalizations({ "en-US": "list", "en-GB": "list" })
      .setDescription("Mitglieder auflisten")
      .setDescriptionLocalizations(loc("Mitglieder auflisten", "List members"))
      .addStringOption((o) =>
        o.setName("suche").setNameLocalizations({ "en-US": "search", "en-GB": "search" }).setDescription("Name oder Rolle").setDescriptionLocalizations(loc("Name oder Rolle", "Name or role")).setMaxLength(40)
      )
  )
  .addSubcommand((s) =>
    s
      .setName("rolle-geben")
      .setNameLocalizations({ "en-US": "role-add", "en-GB": "role-add" })
      .setDescription("Rolle vergeben")
      .setDescriptionLocalizations(loc("Rolle vergeben", "Give a role"))
      .addUserOption(userOpt)
      .addRoleOption(roleOpt)
  )
  .addSubcommand((s) =>
    s
      .setName("rolle-entfernen")
      .setNameLocalizations({ "en-US": "role-remove", "en-GB": "role-remove" })
      .setDescription("Rolle entziehen")
      .setDescriptionLocalizations(loc("Rolle entziehen", "Remove a role"))
      .addUserOption(userOpt)
      .addRoleOption(roleOpt)
  )
  .addSubcommand((s) =>
    s
      .setName("spitzname")
      .setNameLocalizations({ "en-US": "nickname", "en-GB": "nickname" })
      .setDescription("Spitzname ändern oder zurücksetzen")
      .setDescriptionLocalizations(loc("Spitzname ändern oder zurücksetzen", "Change or reset a nickname"))
      .addUserOption(userOpt)
      .addStringOption((o) => o.setName("name").setDescription("Neuer Spitzname (leer = zurücksetzen)").setDescriptionLocalizations(loc("Neuer Spitzname (leer = zurücksetzen)", "New nickname (empty = reset)")).setMaxLength(32))
  );

async function listPayload(ctx: Ctx, query: string | undefined, page: number) {
  const r = await execute(memberList, ctx, { query, page });
  const lines = r.rows.map((m) => `**${m.name}** (<@${m.userId}>)${m.roles.length ? `\n${m.roles.slice(0, 6).join(", ")}` : ""}`);
  const embed = new EmbedBuilder()
    .setTitle(ctx.t("member.list_title"))
    .setDescription(lines.join("\n\n") || ctx.t("common.none"))
    .setFooter({ text: `${ctx.t("member.list_total", { count: r.total })} · ${ctx.t("common.page", { page: r.page, pages: r.pages })}` })
    .setColor(0x5865f2);
  const q = (query ?? "").replace(/:/g, "").slice(0, 40);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`${NS}:p:${r.page - 1}:${q}`).setLabel(ctx.t("common.prev")).setStyle(ButtonStyle.Secondary).setDisabled(r.page <= 1),
    new ButtonBuilder().setCustomId(`${NS}:p:${r.page + 1}:${q}`).setLabel(ctx.t("common.next")).setStyle(ButtonStyle.Secondary).setDisabled(r.page >= r.pages)
  );
  return { embeds: [embed], components: [row] };
}

export async function executeCommand(interaction: ChatInputCommandInteraction, app: App): Promise<void> {
  await withAdmin(app, interaction, async (ctx) => {
    const sub = interaction.options.getSubcommand();
    if (sub === "liste") return respond(interaction, await listPayload(ctx, interaction.options.getString("suche") ?? undefined, 1));
    const user = interaction.options.getUser("mitglied", true);
    if (sub === "info") {
      const i = await execute(memberInfo, ctx, { userId: user.id });
      const status = i.banned ? ctx.t("member.status_banned") : i.timeoutUntil ? ctx.t("member.status_timeout", { until: `<t:${Math.floor(i.timeoutUntil / 1000)}:R>` }) : ctx.t("member.status_ok");
      const embed = new EmbedBuilder()
        .setTitle(ctx.t("member.info_title", { user: i.displayName }))
        .setThumbnail(i.avatarUrl)
        .addFields(
          { name: ctx.t("member.joined"), value: i.joinedAt ? `<t:${Math.floor(i.joinedAt / 1000)}:D>` : "–", inline: true },
          { name: ctx.t("member.created"), value: i.createdAt ? `<t:${Math.floor(i.createdAt / 1000)}:D>` : "–", inline: true },
          { name: ctx.t("member.warnings"), value: String(i.warnings), inline: true },
          { name: ctx.t("member.status"), value: status },
          { name: ctx.t("member.roles"), value: i.roles.map((r) => `<@&${r}>`).join(" ").slice(0, 1000) || "–" }
        )
        .setColor(0x5865f2);
      return respond(interaction, { embeds: [embed] });
    }
    if (sub === "rolle-geben" || sub === "rolle-entfernen") {
      const role = interaction.options.getRole("rolle", true);
      const add = sub === "rolle-geben";
      const r = await execute(add ? memberRoleAdd : memberRoleRemove, ctx, { userId: user.id, roleId: role.id });
      return replyText(interaction, ctx.t(add ? "member.role_added" : "member.role_removed", r));
    }
    if (sub === "spitzname") {
      const nick = interaction.options.getString("name") ?? undefined;
      const r = await execute(memberNick, ctx, { userId: user.id, nick });
      return replyText(interaction, r.nick ? ctx.t("member.nick_set", { user: r.user, nick: r.nick }) : ctx.t("member.nick_cleared", { user: r.user }));
    }
  });
}

export const handler: ComponentHandler = {
  namespace: NS,
  async component(interaction: ComponentInteraction, parts, app) {
    if (!interaction.isButton() || parts[0] !== "p") return;
    await withAdmin(
      app,
      interaction,
      async (ctx) => {
        const page = Number(parts[1]) || 1;
        const query = parts.slice(2).join(":") || undefined;
        await interaction.update(await listPayload(ctx, query, page));
      },
      { defer: false }
    );
  }
};
