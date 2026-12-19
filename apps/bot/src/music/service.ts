import { EmbedBuilder, type Client } from "discord.js";
import { Connectors, Shoukaku, type Player, type Track } from "shoukaku";
import type { Db } from "@zdc/db";
import { t, type Locale } from "@zdc/shared";
import { ActionError } from "../core/action.js";
import { getLocale, getSetting } from "../core/settings-store.js";
import { TrackQueue, endDecision, formatLength, type QueueTrack } from "./queue.js";

export interface MusicOptions {
  host: string;
  port: number;
  password: string;
  defaultVolume: number;
}

interface GuildState {
  queue: TrackQueue;
  player: Player;
  channelId: string;
  textChannelId: string | null;
  idleTimer: NodeJS.Timeout | null;
  volume: number;
}

export type Resolved = { kind: "track" | "search"; tracks: QueueTrack[] } | { kind: "playlist"; name: string; tracks: QueueTrack[] };

const IDLE_LEAVE_MS = 2 * 60 * 1000;
const URL_RE = /^https?:\/\//i;

export function toQueueTrack(track: Track, requestedBy: string): QueueTrack {
  return {
    encoded: track.encoded,
    title: track.info.title,
    author: track.info.author,
    uri: track.info.uri ?? null,
    lengthMs: track.info.length,
    isStream: track.info.isStream,
    artworkUrl: track.info.artworkUrl ?? null,
    requestedBy
  };
}

/** Verbindet Warteschlangen mit Lavalink (Shoukaku) und dem Sprachkanal. */
export class MusicService {
  readonly shoukaku: Shoukaku;
  private states = new Map<string, GuildState>();

  constructor(
    private client: Client,
    private db: Db,
    private opts: MusicOptions
  ) {
    this.shoukaku = new Shoukaku(new Connectors.DiscordJS(client), [{ name: "main", url: `${opts.host}:${opts.port}`, auth: opts.password }], {
      resume: true,
      reconnectTries: 10,
      reconnectInterval: 5
    });
    this.shoukaku.on("error", (name, err) => console.error(`Lavalink ${name}:`, err.message));
    this.shoukaku.on("ready", (name) => console.log(`Lavalink ${name} verbunden`));
    this.shoukaku.on("close", (name, code) => console.warn(`Lavalink ${name} getrennt (${code})`));
  }

  isReady(): boolean {
    return !!this.shoukaku.getIdealNode();
  }

  state(guildId: string): GuildState | undefined {
    return this.states.get(guildId);
  }

  /** Löst Suchtext oder Link auf. Spotify-Links liefert das LavaSrc-Plugin als Metadaten und spielt sie über YouTube. */
  async resolve(query: string, requestedBy: string): Promise<Resolved> {
    const node = this.shoukaku.getIdealNode();
    if (!node) throw new ActionError("music.no_node");
    const text = query.trim();
    const res = await node.rest.resolve(URL_RE.test(text) ? text : `ytsearch:${text}`).catch(() => undefined);
    if (!res || res.loadType === "empty") throw new ActionError("music.nothing_found");
    if (res.loadType === "error") throw new ActionError("music.load_failed");
    if (res.loadType === "track") return { kind: "track", tracks: [toQueueTrack(res.data, requestedBy)] };
    if (res.loadType === "playlist") return { kind: "playlist", name: res.data.info.name, tracks: res.data.tracks.map((x) => toQueueTrack(x, requestedBy)) };
    const first = res.data[0];
    if (!first) throw new ActionError("music.nothing_found");
    return { kind: "search", tracks: [toQueueTrack(first, requestedBy)] };
  }

  async connect(guildId: string, voiceChannelId: string, textChannelId: string | null): Promise<GuildState> {
    const existing = this.states.get(guildId);
    if (existing) {
      if (existing.channelId !== voiceChannelId) throw new ActionError("music.other_channel");
      if (textChannelId) existing.textChannelId = textChannelId;
      return existing;
    }
    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) throw new ActionError("common.guild_only");
    if (!this.isReady()) throw new ActionError("music.no_node");
    const player = await this.shoukaku.joinVoiceChannel({ guildId, channelId: voiceChannelId, shardId: guild.shardId, deaf: true }).catch(() => {
      throw new ActionError("music.join_failed");
    });
    const volume = Math.min(100, Math.max(1, Number((await getSetting<number>(this.db, guildId, "music.default_volume")) ?? this.opts.defaultVolume)));
    await player.setGlobalVolume(volume);
    const state: GuildState = { queue: new TrackQueue(), player, channelId: voiceChannelId, textChannelId, idleTimer: null, volume };
    this.states.set(guildId, state);
    player.on("end", (ev) => {
      // „replaced“ und „stopped“ lösen wir selbst aus (Überspringen, Stopp). Nur echtes Ende rückt nach.
      // Bei „loadFailed“ wird übersprungen (skipped=true), sonst würde loop=track den kaputten Titel endlos wiederholen.
      const d = endDecision(ev.reason);
      if (d.advance) void this.playNext(guildId, d.skipped).catch((e) => console.error("Musik-Fehler:", e));
    });
    // Nach „exception“ folgt von Lavalink immer „end“ (loadFailed). Dort wird weitergespielt, hier nur protokolliert.
    player.on("exception", (ev) => console.warn(`Titel-Fehler in ${guildId}: ${ev.exception?.message ?? "unbekannt"}`));
    // Bei „stuck“ folgt kein „end“, deshalb hier überspringen.
    player.on("stuck", () => void this.playNext(guildId, true).catch((e) => console.error("Musik-Fehler:", e)));
    player.on("closed", () => void this.destroy(guildId));
    return state;
  }

  /** Startet den nächsten Titel oder wartet auf Leerlauf. */
  async playNext(guildId: string, skipped: boolean): Promise<QueueTrack | null> {
    const state = this.states.get(guildId);
    if (!state) return null;
    if (state.idleTimer) clearTimeout(state.idleTimer), (state.idleTimer = null);
    const next = state.queue.advance(skipped);
    if (!next) {
      await state.player.stopTrack().catch(() => undefined);
      state.idleTimer = setTimeout(() => void this.destroy(guildId), IDLE_LEAVE_MS);
      return null;
    }
    await state.player.playTrack({ track: { encoded: next.encoded } });
    if (!(skipped === false && state.queue.loop === "track")) void this.announce(guildId, next);
    return next;
  }

  /** Nimmt Titel auf. Läuft nichts, startet der erste sofort. */
  async enqueue(guildId: string, tracks: QueueTrack[]): Promise<{ added: number; startedNow: boolean }> {
    const state = this.states.get(guildId);
    if (!state) throw new ActionError("music.not_playing");
    const added = state.queue.add(tracks);
    const startedNow = state.queue.current === null && added > 0;
    if (startedNow) await this.playNext(guildId, true);
    return { added, startedNow };
  }

  async stop(guildId: string): Promise<void> {
    const state = this.states.get(guildId);
    if (!state) throw new ActionError("music.not_playing");
    state.queue.clear();
    await this.destroy(guildId);
  }

  async destroy(guildId: string): Promise<void> {
    const state = this.states.get(guildId);
    if (!state) return;
    this.states.delete(guildId);
    if (state.idleTimer) clearTimeout(state.idleTimer);
    state.player.removeAllListeners();
    await this.shoukaku.leaveVoiceChannel(guildId).catch(() => undefined);
  }

  async setVolume(guildId: string, volume: number): Promise<void> {
    const state = this.states.get(guildId);
    if (!state) throw new ActionError("music.not_playing");
    state.volume = volume;
    await state.player.setGlobalVolume(volume);
  }

  async setPaused(guildId: string, paused: boolean): Promise<void> {
    const state = this.states.get(guildId);
    if (!state?.queue.current) throw new ActionError("music.not_playing");
    await state.player.setPaused(paused);
  }

  nowPlayingEmbed(locale: Locale, track: QueueTrack, extra?: { position?: number; volume?: number }): EmbedBuilder {
    const embed = new EmbedBuilder()
      .setTitle(t(locale, "music.now_playing"))
      .setDescription(track.uri ? `**[${track.title}](${track.uri})**\n${track.author}` : `**${track.title}**\n${track.author}`)
      .addFields({ name: t(locale, "music.length"), value: formatLength(track.lengthMs, track.isStream), inline: true }, { name: t(locale, "music.requested_by"), value: `<@${track.requestedBy}>`, inline: true })
      .setColor(0x1db954);
    if (track.artworkUrl) embed.setThumbnail(track.artworkUrl);
    if (extra?.volume !== undefined) embed.setFooter({ text: `${t(locale, "music.volume")}: ${extra.volume}` });
    return embed;
  }

  /** „Now Playing“-Karte in den Textkanal posten (Einstellung music.announce). */
  private async announce(guildId: string, track: QueueTrack): Promise<void> {
    const state = this.states.get(guildId);
    if (!state) return;
    try {
      if (!(await getSetting<boolean>(this.db, guildId, "music.announce"))) return;
      const channelId = state.textChannelId ?? (await getSetting<string | null>(this.db, guildId, "music.text_channel"));
      if (!channelId) return;
      const channel = await this.client.channels.fetch(channelId).catch(() => null);
      if (!channel || !channel.isTextBased() || !("send" in channel)) return;
      await channel.send({ embeds: [this.nowPlayingEmbed(await getLocale(this.db, guildId), track, { volume: state.volume })] });
    } catch {
      // Die Ankündigung ist optional und darf die Wiedergabe nie stören.
    }
  }

  /** Karte für „Jetzt läuft“ per Befehl (Teilen). */
  async postNowPlaying(guildId: string, channelId: string): Promise<boolean> {
    const state = this.states.get(guildId);
    const track = state?.queue.current;
    if (!state || !track) throw new ActionError("music.not_playing");
    const channel = await this.client.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased() || !("send" in channel)) return false;
    await channel.send({ embeds: [this.nowPlayingEmbed(await getLocale(this.db, guildId), track, { volume: state.volume })] });
    return true;
  }
}
