import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import { t, type Locale, type MessageKey } from "@zdc/shared";
import type { App } from "../app.js";
import { casinoBlackjackAct, casinoBlackjackStart, casinoRoulette, type BlackjackResult } from "../actions/casino.js";
import { execute } from "../core/action.js";
import type { Ctx } from "../core/ctx.js";
import { respond, withMember } from "../core/discord.js";
import type { ComponentHandler, ComponentInteraction } from "../core/interactions.js";
import { ROULETTE_KINDS, cardLabel, handValue } from "../bank/games.js";

const NS = "cas";
const loc = (de: string, en: string) => ({ "en-US": en, "en-GB": en, de });
const stakeOpt = (o: import("discord.js").SlashCommandIntegerOption) =>
  o.setName("einsatz").setNameLocalizations({ "en-US": "stake", "en-GB": "stake" }).setDescription("Einsatz").setDescriptionLocalizations(loc("Einsatz", "Stake")).setRequired(true).setMinValue(1).setMaxValue(1_000_000_000);

export const data = new SlashCommandBuilder()
  .setName("casino")
  .setDescription("Blackjack und Roulette mit virtueller Währung.")
  .setDescriptionLocalizations(loc("Blackjack und Roulette mit virtueller Währung.", "Blackjack and roulette with virtual currency."))
  .addSubcommand((s) => s.setName("blackjack").setDescription("Blackjack spielen").setDescriptionLocalizations(loc("Blackjack spielen", "Play blackjack")).addIntegerOption(stakeOpt))
  .addSubcommand((s) =>
    s
      .setName("roulette")
      .setDescription("Roulette spielen")
      .setDescriptionLocalizations(loc("Roulette spielen", "Play roulette"))
      .addIntegerOption(stakeOpt)
      .addStringOption((o) =>
        o
          .setName("wette")
          .setNameLocalizations({ "en-US": "bet", "en-GB": "bet" })
          .setDescription("Worauf setzt du?")
          .setDescriptionLocalizations(loc("Worauf setzt du?", "What do you bet on?"))
          .setRequired(true)
          .addChoices(...ROULETTE_KINDS.map((k) => ({ name: t("de", `casino.bet.${k}` as MessageKey), name_localizations: { "en-US": t("en", `casino.bet.${k}` as MessageKey), "en-GB": t("en", `casino.bet.${k}` as MessageKey) }, value: k })))
      )
      .addIntegerOption((o) => o.setName("zahl").setNameLocalizations({ "en-US": "number", "en-GB": "number" }).setDescription("Zahl 0 bis 36 (nur bei Wette Zahl)").setDescriptionLocalizations(loc("Zahl 0 bis 36 (nur bei Wette Zahl)", "Number 0 to 36 (only for the number bet)")).setMinValue(0).setMaxValue(36))
  );

const hand = (cards: number[]) => cards.map(cardLabel).join(" ");

function blackjackPayload(ctx: Ctx, r: BlackjackResult) {
  const embed = new EmbedBuilder().setTitle(ctx.t("casino.bj_title")).setColor(r.finished ? (r.outcome === "lose" || r.outcome === "bust" ? 0xed4245 : 0x3ecf8e) : 0x5865f2);
  const dealerShown = r.finished ? r.dealer : r.dealer.slice(0, 1);
  const dealerTotal = r.finished ? handValue(r.dealer).total : handValue(r.dealer.slice(0, 1)).total;
  embed.addFields(
    { name: ctx.t("casino.bj_you", { total: handValue(r.player).total }), value: hand(r.player), inline: true },
    { name: r.finished ? ctx.t("casino.bj_dealer", { total: dealerTotal }) : ctx.t("casino.bj_dealer_hidden"), value: `${hand(dealerShown)}${r.finished ? "" : " ?"}`, inline: true }
  );
  const lines = [ctx.t("casino.bj_stake", { stake: r.stake })];
  if (r.finished && r.outcome) lines.unshift(ctx.t(`casino.bj_outcome.${r.outcome}` as MessageKey));
  if (r.finished) lines.push(ctx.t("casino.balance_now", { balance: r.balance }));
  embed.setDescription(lines.join("\n"));
  if (r.finished) return { embeds: [embed], components: [] };
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`${NS}:bj:hit:${r.roundId}`).setLabel(ctx.t("casino.bj_hit")).setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`${NS}:bj:stand:${r.roundId}`).setLabel(ctx.t("casino.bj_stand")).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`${NS}:bj:double:${r.roundId}`).setLabel(ctx.t("casino.bj_double")).setStyle(ButtonStyle.Success).setDisabled(!r.canDouble)
  );
  return { embeds: [embed], components: [row] };
}

export async function executeCommand(interaction: ChatInputCommandInteraction, app: App): Promise<void> {
  // Spielrunden sind öffentlich sichtbar, die Buttons funktionieren aber nur für den Spieler.
  await withMember(
    app,
    interaction,
    async (ctx) => {
      const sub = interaction.options.getSubcommand();
      const stake = interaction.options.getInteger("einsatz", true);
      if (sub === "blackjack") {
        const r = await execute(casinoBlackjackStart, ctx, { stake });
        return respond(interaction, blackjackPayload(ctx, r));
      }
      const kind = interaction.options.getString("wette", true) as (typeof ROULETTE_KINDS)[number];
      const r = await execute(casinoRoulette, ctx, { stake, kind, number: interaction.options.getInteger("zahl") ?? undefined });
      const betName = r.bet.kind === "zahl" ? `${ctx.t("casino.bet.zahl")} ${r.bet.n}` : ctx.t(`casino.bet.${r.bet.kind}` as MessageKey);
      const embed = new EmbedBuilder()
        .setTitle(ctx.t("casino.roulette_title"))
        .setColor(r.won ? 0x3ecf8e : 0xed4245)
        .setDescription(
          [
            ctx.t("casino.your_bet", { bet: betName, stake: r.stake }),
            ctx.t("casino.roulette_result", { number: r.result, color: ctx.t(`casino.color.${r.color}` as MessageKey) }),
            r.won ? ctx.t("casino.won", { payout: r.payout, profit: r.profit }) : ctx.t("casino.lost", { stake: r.stake }),
            ctx.t("casino.balance_now", { balance: r.balance })
          ].join("\n")
        );
      await respond(interaction, { embeds: [embed] });
    },
    { ephemeral: false }
  );
}

export const handler: ComponentHandler = {
  namespace: NS,
  async component(interaction: ComponentInteraction, parts, app) {
    if (!interaction.isButton() || parts[0] !== "bj") return;
    const [, move, roundId] = parts;
    if (!move || !roundId) return;
    await withMember(
      app,
      interaction,
      async (ctx) => {
        await interaction.deferUpdate();
        const r = await execute(casinoBlackjackAct, ctx, { roundId, move: move as "hit" | "stand" | "double" });
        await interaction.editReply(blackjackPayload(ctx, r));
      },
      { defer: false }
    );
  }
};

export type { Locale };
