import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import { randomBytes } from "node:crypto";
import type { App } from "../app.js";
import { bankAdjust, bankBalance, bankDaily, bankLeaderboard, bankTransfer } from "../actions/bank.js";
import { loadEconomy, money } from "../actions/economy.js";
import { execute } from "../core/action.js";
import { putPending, takePending } from "../core/pending.js";
import { replyText, requireAdmin, respond, withMember } from "../core/discord.js";
import type { ComponentHandler, ComponentInteraction } from "../core/interactions.js";

const NS = "bank";
const loc = (de: string, en: string) => ({ "en-US": en, "en-GB": en, de });

export const data = new SlashCommandBuilder()
  .setName("bank")
  .setDescription("Konto, Täglich, Überweisung und Rangliste.")
  .setDescriptionLocalizations(loc("Konto, Täglich, Überweisung und Rangliste.", "Account, daily reward, transfers and leaderboard."))
  .addSubcommand((s) =>
    s
      .setName("konto")
      .setNameLocalizations({ "en-US": "account", "en-GB": "account" })
      .setDescription("Kontostand anzeigen")
      .setDescriptionLocalizations(loc("Kontostand anzeigen", "Show a balance"))
      .addUserOption((o) => o.setName("mitglied").setNameLocalizations({ "en-US": "member", "en-GB": "member" }).setDescription("Anderes Mitglied (nur Verwaltung)").setDescriptionLocalizations(loc("Anderes Mitglied (nur Verwaltung)", "Another member (admins only)")))
  )
  .addSubcommand((s) =>
    s.setName("taeglich").setNameLocalizations({ "en-US": "daily", "en-GB": "daily" }).setDescription("Tägliche Belohnung abholen").setDescriptionLocalizations(loc("Tägliche Belohnung abholen", "Claim your daily reward"))
  )
  .addSubcommand((s) =>
    s
      .setName("ueberweisung")
      .setNameLocalizations({ "en-US": "transfer", "en-GB": "transfer" })
      .setDescription("Geld an ein Mitglied überweisen")
      .setDescriptionLocalizations(loc("Geld an ein Mitglied überweisen", "Transfer money to a member"))
      .addUserOption((o) => o.setName("empfaenger").setNameLocalizations({ "en-US": "recipient", "en-GB": "recipient" }).setDescription("Empfänger").setDescriptionLocalizations(loc("Empfänger", "Recipient")).setRequired(true))
      .addIntegerOption((o) => o.setName("betrag").setNameLocalizations({ "en-US": "amount", "en-GB": "amount" }).setDescription("Betrag").setDescriptionLocalizations(loc("Betrag", "Amount")).setRequired(true).setMinValue(1).setMaxValue(1_000_000_000))
  )
  .addSubcommand((s) => s.setName("rangliste").setNameLocalizations({ "en-US": "leaderboard", "en-GB": "leaderboard" }).setDescription("Reichste Mitglieder").setDescriptionLocalizations(loc("Reichste Mitglieder", "Richest members")))
  .addSubcommand((s) =>
    s
      .setName("korrektur")
      .setNameLocalizations({ "en-US": "adjust", "en-GB": "adjust" })
      .setDescription("Konto korrigieren (Verwaltung, per Ledger-Buchung)")
      .setDescriptionLocalizations(loc("Konto korrigieren (Verwaltung, per Ledger-Buchung)", "Adjust an account (admins, as a ledger entry)"))
      .addUserOption((o) => o.setName("mitglied").setNameLocalizations({ "en-US": "member", "en-GB": "member" }).setDescription("Mitglied").setDescriptionLocalizations(loc("Mitglied", "Member")).setRequired(true))
      .addIntegerOption((o) => o.setName("betrag").setNameLocalizations({ "en-US": "amount", "en-GB": "amount" }).setDescription("Positiv = gutschreiben, negativ = abziehen").setDescriptionLocalizations(loc("Positiv = gutschreiben, negativ = abziehen", "Positive = credit, negative = debit")).setRequired(true).setMinValue(-1_000_000_000).setMaxValue(1_000_000_000))
      .addStringOption((o) => o.setName("grund").setNameLocalizations({ "en-US": "reason", "en-GB": "reason" }).setDescription("Grund").setDescriptionLocalizations(loc("Grund", "Reason")).setMaxLength(200))
  );

interface PendingTransfer {
  from: string;
  to: string;
  amount: number;
  key: string;
}

export async function executeCommand(interaction: ChatInputCommandInteraction, app: App): Promise<void> {
  const sub = interaction.options.getSubcommand();
  await withMember(app, interaction, async (ctx, member) => {
    if (sub === "konto") {
      const other = interaction.options.getUser("mitglied");
      if (other && other.id !== ctx.actorId && !(await requireAdmin(app, interaction, ctx, member))) return;
      const target = other?.id ?? ctx.actorId;
      const r = await execute(bankBalance, ctx, { userId: target });
      return replyText(interaction, ctx.t("bank.balance", { user: `<@${target}>`, amount: r.balance }));
    }
    if (sub === "taeglich") {
      const r = await execute(bankDaily, ctx, {});
      return replyText(interaction, ctx.t("bank.daily", { reward: r.reward, amount: r.balance }));
    }
    if (sub === "ueberweisung") {
      const to = interaction.options.getUser("empfaenger", true);
      const amount = interaction.options.getInteger("betrag", true);
      const eco = await loadEconomy(app.db, ctx.guildId);
      const nonce = putPending<PendingTransfer>({ from: ctx.actorId, to: to.id, amount, key: randomBytes(8).toString("hex") });
      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`${NS}:ok:${nonce}`).setLabel(ctx.t("common.confirm")).setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`${NS}:no:${nonce}`).setLabel(ctx.t("common.cancel")).setStyle(ButtonStyle.Secondary)
      );
      return respond(interaction, { content: ctx.t("bank.transfer_confirm", { amount: money(amount, eco.currency), user: `<@${to.id}>` }), components: [row] });
    }
    if (sub === "rangliste") {
      const r = await execute(bankLeaderboard, ctx, {});
      const lines = r.rows.map((x, i) => `**${i + 1}.** <@${x.userId}> · ${x.balance}`);
      const embed = new EmbedBuilder().setTitle(ctx.t("bank.leaderboard_title")).setDescription(lines.join("\n") || ctx.t("common.none")).setColor(0xf5b942);
      return respond(interaction, { embeds: [embed] });
    }
    if (sub === "korrektur") {
      if (!(await requireAdmin(app, interaction, ctx, member))) return;
      const user = interaction.options.getUser("mitglied", true);
      const delta = interaction.options.getInteger("betrag", true);
      const r = await execute(bankAdjust, ctx, { userId: user.id, delta, reason: interaction.options.getString("grund") ?? undefined });
      return replyText(interaction, ctx.t("bank.adjusted", { user: `<@${user.id}>`, delta: r.delta, amount: r.balance }));
    }
  });
}

export const handler: ComponentHandler = {
  namespace: NS,
  async component(interaction: ComponentInteraction, parts, app) {
    const [kind, nonce] = parts;
    if (!nonce || !interaction.isButton()) return;
    await withMember(
      app,
      interaction,
      async (ctx) => {
        const p = takePending<PendingTransfer>(nonce);
        if (!p) return void (await interaction.update({ content: ctx.t("common.expired"), components: [] }));
        if (p.from !== interaction.user.id) return void (await replyText(interaction, ctx.t("common.not_yours")));
        if (kind === "no") return void (await interaction.update({ content: ctx.t("common.cancelled"), components: [] }));
        await interaction.deferUpdate();
        const eco = await loadEconomy(app.db, ctx.guildId);
        const r = await execute(bankTransfer, ctx, { toUserId: p.to, amount: p.amount, key: p.key });
        await interaction.editReply({ content: ctx.t("bank.transfer_done", { amount: money(p.amount, eco.currency), user: `<@${p.to}>`, balance: r.balance }), components: [] });
      },
      { defer: false }
    );
  }
};
