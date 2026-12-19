import { AutocompleteInteraction, ChannelType, EmbedBuilder, SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import type { MessageKey } from "@zdc/shared";
import type { App } from "../app.js";
import {
  musicLoop,
  musicPause,
  musicPlay,
  musicQueue,
  musicRemove,
  musicShareNow,
  musicShuffle,
  musicSkip,
  musicStop,
  musicVolume,
  playlistDelete,
  playlistImport,
  playlistList,
  playlistLoad,
  playlistSave,
  playlistShare
} from "../actions/music.js";
import { execute } from "../core/action.js";
import { ctxFrom, replyText, respond, withMember } from "../core/discord.js";
import { formatLength } from "../music/queue.js";

const loc = (de: string, en: string) => ({ "en-US": en, "en-GB": en, de });
const sub = (b: { addSubcommand(f: (s: import("discord.js").SlashCommandSubcommandBuilder) => import("discord.js").SlashCommandSubcommandBuilder): unknown }, de: string, en: string, descDe: string, descEn: string, fn?: (s: import("discord.js").SlashCommandSubcommandBuilder) => unknown) =>
  b.addSubcommand((s) => {
    s.setName(de).setNameLocalizations({ "en-US": en, "en-GB": en }).setDescription(descDe).setDescriptionLocalizations(loc(descDe, descEn));
    fn?.(s);
    return s;
  });
const nameOpt = (s: import("discord.js").SlashCommandSubcommandBuilder, auto = true) =>
  s.addStringOption((o) => o.setName("name").setDescription("Name der Playlist").setDescriptionLocalizations(loc("Name der Playlist", "Playlist name")).setRequired(true).setMaxLength(60).setAutocomplete(auto));

const builder = new SlashCommandBuilder().setName("musik").setNameLocalizations({ "en-US": "music", "en-GB": "music" }).setDescription("Musik im Sprachkanal.").setDescriptionLocalizations(loc("Musik im Sprachkanal.", "Music in voice channels."));
sub(builder, "abspielen", "play", "Titel oder Playlist abspielen (YouTube, Spotify, Link oder Suche)", "Play a track or playlist (YouTube, Spotify, link or search)", (s) =>
  s.addStringOption((o) => o.setName("suche").setNameLocalizations({ "en-US": "query", "en-GB": "query" }).setDescription("Suchtext oder Link").setDescriptionLocalizations(loc("Suchtext oder Link", "Search text or link")).setRequired(true).setMaxLength(500))
);
sub(builder, "stopp", "stop", "Wiedergabe beenden und Warteschlange leeren", "Stop playback and clear the queue");
sub(builder, "pause", "pause", "Pausieren oder fortsetzen", "Pause or resume", (s) =>
  s.addBooleanOption((o) => o.setName("pausiert").setNameLocalizations({ "en-US": "paused", "en-GB": "paused" }).setDescription("An = pausieren, aus = fortsetzen (Standard: pausieren)").setDescriptionLocalizations(loc("An = pausieren, aus = fortsetzen (Standard: pausieren)", "On = pause, off = resume (default: pause)")))
);
sub(builder, "ueberspringen", "skip", "Aktuellen Titel überspringen", "Skip the current track");
sub(builder, "lautstaerke", "volume", "Lautstärke setzen", "Set the volume", (s) =>
  s.addIntegerOption((o) => o.setName("wert").setNameLocalizations({ "en-US": "value", "en-GB": "value" }).setDescription("1 bis 100").setDescriptionLocalizations(loc("1 bis 100", "1 to 100")).setRequired(true).setMinValue(1).setMaxValue(100))
);
sub(builder, "warteschlange", "queue", "Warteschlange anzeigen", "Show the queue");
sub(builder, "mischen", "shuffle", "Warteschlange mischen", "Shuffle the queue");
sub(builder, "wiederholen", "repeat", "Wiederholung einstellen", "Set repeat mode", (s) =>
  s.addStringOption((o) => o.setName("modus").setNameLocalizations({ "en-US": "mode", "en-GB": "mode" }).setDescription("Modus").setDescriptionLocalizations(loc("Modus", "Mode")).setRequired(true).addChoices({ name: "off", value: "off" }, { name: "track", value: "track" }, { name: "queue", value: "queue" }))
);
sub(builder, "entfernen", "remove", "Titel aus der Warteschlange entfernen", "Remove a track from the queue", (s) =>
  s.addIntegerOption((o) => o.setName("position").setDescription("Position in der Warteschlange").setDescriptionLocalizations(loc("Position in der Warteschlange", "Position in the queue")).setRequired(true).setMinValue(1))
);
sub(builder, "teilen", "share", "„Jetzt läuft“-Karte in einen Kanal posten", "Post the now-playing card in a channel", (s) =>
  s.addChannelOption((o) => o.setName("kanal").setNameLocalizations({ "en-US": "channel", "en-GB": "channel" }).setDescription("Kanal, sonst dieser").setDescriptionLocalizations(loc("Kanal, sonst dieser", "Channel, otherwise this one")).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice))
);
sub(builder, "playlist-speichern", "playlist-save", "Warteschlange als Playlist speichern", "Save the queue as a playlist", (s) => {
  nameOpt(s, false);
  s.addStringOption((o) => o.setName("art").setNameLocalizations({ "en-US": "scope", "en-GB": "scope" }).setDescription("Persönlich oder für den Server (nur Verwalter)").setDescriptionLocalizations(loc("Persönlich oder für den Server (nur Verwalter)", "Personal or server-wide (admins only)")).addChoices({ name: "user", value: "user" }, { name: "guild", value: "guild" }));
});
sub(builder, "playlists", "playlists", "Deine und die Server-Playlists anzeigen", "Show your and the server's playlists");
sub(builder, "playlist-laden", "playlist-load", "Playlist abspielen", "Play a playlist", (s) => {
  nameOpt(s);
  s.addBooleanOption((o) => o.setName("mischen").setNameLocalizations({ "en-US": "shuffle", "en-GB": "shuffle" }).setDescription("Gemischt abspielen").setDescriptionLocalizations(loc("Gemischt abspielen", "Play shuffled")));
});
sub(builder, "playlist-loeschen", "playlist-delete", "Playlist löschen", "Delete a playlist", (s) => nameOpt(s));
sub(builder, "playlist-teilen", "playlist-share", "Share-Code für eine Playlist erzeugen", "Create a share code for a playlist", (s) => nameOpt(s));
sub(builder, "playlist-import", "playlist-import", "Playlist per Share-Code übernehmen", "Import a playlist by share code", (s) =>
  s.addStringOption((o) => o.setName("code").setDescription("Share-Code").setDescriptionLocalizations(loc("Share-Code", "Share code")).setRequired(true).setMaxLength(20))
);
export const data = builder;

export async function executeCommand(interaction: ChatInputCommandInteraction, app: App): Promise<void> {
  const name = interaction.options.getSubcommand();
  await withMember(app, interaction, async (ctx) => {
    const msg = (k: MessageKey, v?: Record<string, string | number>) => replyText(interaction, ctx.t(k, v));
    const plName = () => interaction.options.getString("name", true);
    switch (name) {
      case "abspielen": {
        const r = await execute(musicPlay, ctx, { query: interaction.options.getString("suche", true), textChannelId: interaction.channelId });
        if (r.kind === "playlist") return msg("music.queued_playlist", { count: r.added, name: r.name ?? "" });
        return r.startedNow ? msg("music.started_track", { title: r.title }) : msg("music.queued_track", { title: r.title, position: r.position });
      }
      case "stopp":
        await execute(musicStop, ctx, {});
        return msg("music.stopped");
      case "pause": {
        const paused = interaction.options.getBoolean("pausiert") ?? true;
        await execute(musicPause, ctx, { paused });
        return msg(paused ? "music.paused" : "music.resumed");
      }
      case "ueberspringen": {
        const r = await execute(musicSkip, ctx, {});
        return msg(r.next ? "music.skipped" : "music.skipped_last");
      }
      case "lautstaerke": {
        const r = await execute(musicVolume, ctx, { volume: interaction.options.getInteger("wert", true) });
        return msg("music.volume_set", { volume: r.volume });
      }
      case "mischen":
        await execute(musicShuffle, ctx, {});
        return msg("music.shuffled");
      case "wiederholen": {
        const r = await execute(musicLoop, ctx, { mode: interaction.options.getString("modus", true) });
        return msg("music.loop_set", { mode: ctx.t(`music.loop.${r.mode}` as MessageKey) });
      }
      case "entfernen": {
        const r = await execute(musicRemove, ctx, { position: interaction.options.getInteger("position", true) });
        return msg("music.removed", { title: r.title });
      }
      case "teilen": {
        await execute(musicShareNow, ctx, { channelId: interaction.options.getChannel("kanal")?.id ?? interaction.channelId });
        return msg("music.posted");
      }
      case "warteschlange": {
        const r = await execute(musicQueue, ctx, {});
        if (!r.current) return msg("music.queue_empty");
        const lines = [ctx.t("music.queue_current", { title: r.current.title }), ...r.upcoming.map((t, i) => ctx.t("music.queue_line", { position: i + 1, title: t.title, length: formatLength(t.lengthMs, t.isStream) }))];
        if (r.count > r.upcoming.length) lines.push(ctx.t("music.queue_more", { count: r.count - r.upcoming.length }));
        const embed = new EmbedBuilder().setTitle(ctx.t("music.queue_title")).setDescription(lines.join("\n")).setColor(0x1db954).setFooter({ text: ctx.t("music.queue_footer", { count: r.count, length: formatLength(r.totalMs), mode: ctx.t(`music.loop.${r.loop}` as MessageKey) }) });
        return respond(interaction, { embeds: [embed] });
      }
      case "playlist-speichern": {
        const r = await execute(playlistSave, ctx, { name: plName(), scope: interaction.options.getString("art") ?? "user" });
        return msg("pl.saved", { name: r.name, count: r.count });
      }
      case "playlists": {
        const r = await execute(playlistList, ctx, {});
        const lines = r.playlists.map((p) => ctx.t("pl.list_line", { name: p.name, count: p.count, scope: ctx.t(`pl.scope.${p.scope}` as MessageKey) }));
        return respond(interaction, { embeds: [new EmbedBuilder().setTitle(ctx.t("pl.list_title")).setDescription(lines.join("\n") || ctx.t("common.none")).setColor(0x1db954)] });
      }
      case "playlist-laden": {
        const r = await execute(playlistLoad, ctx, { name: plName(), shuffle: interaction.options.getBoolean("mischen") ?? false, textChannelId: interaction.channelId });
        return msg("pl.loaded", { count: r.count, name: r.name });
      }
      case "playlist-loeschen": {
        const r = await execute(playlistDelete, ctx, { name: plName() });
        return msg("pl.deleted", { name: r.name });
      }
      case "playlist-teilen": {
        const r = await execute(playlistShare, ctx, { name: plName() });
        return msg("pl.shared", { name: r.name, code: r.code });
      }
      case "playlist-import": {
        const r = await execute(playlistImport, ctx, { code: interaction.options.getString("code", true) });
        return msg("pl.imported", { name: r.name, count: r.count });
      }
    }
  });
}

export async function autocomplete(interaction: AutocompleteInteraction, app: App): Promise<void> {
  const c = await ctxFrom(app, interaction as never).catch(() => null);
  if (!c) return void (await interaction.respond([]));
  const q = interaction.options.getFocused().toLowerCase();
  const r = await execute(playlistList, c.ctx, {});
  await interaction.respond(r.playlists.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 25).map((p) => ({ name: p.name, value: p.name })));
}
