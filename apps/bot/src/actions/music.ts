import { and, asc, eq, or } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { musicPlaylistTracks, musicPlaylists } from "@zdc/db";
import { ActionError, defineAction } from "../core/action.js";
import { writeAudit } from "../core/audit.js";
import type { Ctx } from "../core/ctx.js";
import { ID_PATTERN, fetchMember, guildOf } from "../core/guild-utils.js";
import { isAdminMember } from "../core/rights.js";
import type { LoopMode, QueueTrack } from "../music/queue.js";
import type { MusicService } from "../music/service.js";

const channelId = z.string().regex(ID_PATTERN).optional();
const MAX_PLAYLIST_TRACKS = 200;
const LOOP_MODES = ["off", "track", "queue"] as const;

function musicOf(ctx: Ctx): MusicService {
  if (!ctx.music) throw new ActionError("music.no_node");
  return ctx.music;
}

async function voiceChannelOf(ctx: Ctx, given?: string): Promise<string> {
  if (given) return given;
  const member = await fetchMember(guildOf(ctx), ctx.actorId);
  const id = member?.voice.channelId;
  if (!id) throw new ActionError("music.not_in_voice");
  return id;
}

/** Steuerbefehle (Stopp, Überspringen …) nur aus dem Sprachkanal des Bots. Dashboard und Verwaltung dürfen immer. */
async function assertControl(ctx: Ctx) {
  const music = musicOf(ctx);
  const state = music.state(ctx.guildId);
  if (!state) throw new ActionError("music.not_playing");
  if (ctx.source === "command") {
    const guild = guildOf(ctx);
    const member = await fetchMember(guild, ctx.actorId);
    if (member?.voice.channelId !== state.channelId && !(member && (await isAdminMember(ctx.db, guild, member)))) throw new ActionError("music.not_in_voice");
  }
  return { music, state };
}

const audit = (ctx: Ctx, eventType: string, payload: Record<string, unknown> = {}) =>
  writeAudit(ctx.db, ctx.client, { guildId: ctx.guildId, actorType: ctx.source === "dashboard" ? "dashboard" : "user", actorId: ctx.actorId, source: ctx.source === "dashboard" ? "dashboard" : "command", eventType, targetType: "music", payload });

export const musicPlay = defineAction({
  name: "music.play",
  rights: "public",
  input: z.object({ query: z.string().trim().min(1).max(500), voiceChannelId: channelId, textChannelId: channelId }),
  command: "/musik abspielen",
  dashboard: "offen",
  async run(ctx, input) {
    const music = musicOf(ctx);
    const voiceId = await voiceChannelOf(ctx, input.voiceChannelId);
    const resolved = await music.resolve(input.query, ctx.actorId);
    await music.connect(ctx.guildId, voiceId, input.textChannelId ?? null);
    const state = music.state(ctx.guildId)!;
    const waiting = state.queue.upcoming.length + (state.queue.current ? 1 : 0);
    const { added, startedNow } = await music.enqueue(ctx.guildId, resolved.tracks);
    await audit(ctx, "music.play", { query: input.query, added });
    return { kind: resolved.kind, name: resolved.kind === "playlist" ? resolved.name : null, title: resolved.tracks[0]?.title ?? "", added, startedNow, position: waiting + 1 };
  }
});

export const musicStop = defineAction({
  name: "music.stop",
  rights: "public",
  input: z.object({}),
  command: "/musik stopp",
  dashboard: "offen",
  async run(ctx) {
    const { music } = await assertControl(ctx);
    await music.stop(ctx.guildId);
    await audit(ctx, "music.stop");
    return {};
  }
});

export const musicPause = defineAction({
  name: "music.pause",
  rights: "public",
  input: z.object({ paused: z.boolean() }),
  command: "/musik pause",
  dashboard: "offen",
  async run(ctx, input) {
    const { music } = await assertControl(ctx);
    await music.setPaused(ctx.guildId, input.paused);
    return { paused: input.paused };
  }
});

export const musicSkip = defineAction({
  name: "music.skip",
  rights: "public",
  input: z.object({}),
  command: "/musik ueberspringen",
  dashboard: "offen",
  async run(ctx) {
    const { music } = await assertControl(ctx);
    const next = await music.playNext(ctx.guildId, true);
    await audit(ctx, "music.skip");
    return { next: next?.title ?? null };
  }
});

export const musicVolume = defineAction({
  name: "music.volume",
  rights: "public",
  input: z.object({ volume: z.number().int().min(1).max(100) }),
  command: "/musik lautstaerke",
  dashboard: "offen",
  async run(ctx, input) {
    const { music } = await assertControl(ctx);
    await music.setVolume(ctx.guildId, input.volume);
    return { volume: input.volume };
  }
});

export const musicShuffle = defineAction({
  name: "music.shuffle",
  rights: "public",
  input: z.object({}),
  command: "/musik mischen",
  dashboard: "offen",
  async run(ctx) {
    const { state } = await assertControl(ctx);
    state.queue.shuffle();
    return {};
  }
});

export const musicLoop = defineAction({
  name: "music.loop",
  rights: "public",
  input: z.object({ mode: z.enum(LOOP_MODES) }),
  command: "/musik wiederholen",
  dashboard: "offen",
  async run(ctx, input) {
    const { state } = await assertControl(ctx);
    state.queue.loop = input.mode as LoopMode;
    return { mode: input.mode };
  }
});

export const musicRemove = defineAction({
  name: "music.remove",
  rights: "public",
  input: z.object({ position: z.number().int().min(1) }),
  command: "/musik entfernen",
  dashboard: "offen",
  async run(ctx, input) {
    const { state } = await assertControl(ctx);
    const removed = state.queue.remove(input.position);
    if (!removed) throw new ActionError("music.remove_invalid");
    return { title: removed.title };
  }
});

export const musicQueue = defineAction({
  name: "music.queue",
  rights: "public",
  input: z.object({}),
  command: "/musik warteschlange",
  dashboard: "offen",
  async run(ctx) {
    const state = musicOf(ctx).state(ctx.guildId);
    if (!state) return { current: null as QueueTrack | null, upcoming: [] as QueueTrack[], loop: "off" as LoopMode, totalMs: 0, count: 0 };
    return { current: state.queue.current, upcoming: state.queue.upcoming.slice(0, 15), loop: state.queue.loop, totalMs: state.queue.totalLengthMs, count: state.queue.upcoming.length };
  }
});

/** „Jetzt läuft“-Karte in einen Kanal posten (Teilen). */
export const musicShareNow = defineAction({
  name: "music.share_now",
  rights: "public",
  input: z.object({ channelId: z.string().regex(ID_PATTERN) }),
  command: "/musik teilen",
  dashboard: "offen",
  async run(ctx, input) {
    const ok = await musicOf(ctx).postNowPlaying(ctx.guildId, input.channelId);
    if (!ok) throw new ActionError("music.post_failed");
    return {};
  }
});

// ---------- Playlists ----------

type Playlist = typeof musicPlaylists.$inferSelect;

async function findPlaylist(ctx: Ctx, name: string): Promise<Playlist | null> {
  const rows = await ctx.db
    .select()
    .from(musicPlaylists)
    .where(and(eq(musicPlaylists.guildId, ctx.guildId), eq(musicPlaylists.name, name), or(eq(musicPlaylists.ownerUserId, ctx.actorId), eq(musicPlaylists.scope, "guild"))));
  return rows.find((r) => r.scope === "user") ?? rows[0] ?? null;
}

async function tracksOf(ctx: Ctx, playlistId: number) {
  return ctx.db.select().from(musicPlaylistTracks).where(eq(musicPlaylistTracks.playlistId, playlistId)).orderBy(asc(musicPlaylistTracks.position));
}

export const playlistSave = defineAction({
  name: "playlist.save",
  rights: "public",
  input: z.object({ name: z.string().trim().min(1).max(60), scope: z.enum(["user", "guild"]).default("user") }),
  command: "/musik playlist-speichern",
  dashboard: "offen",
  async run(ctx, input) {
    const guild = guildOf(ctx);
    if (input.scope === "guild") {
      const member = await fetchMember(guild, ctx.actorId);
      if (ctx.source !== "dashboard" && !(member && (await isAdminMember(ctx.db, guild, member)))) throw new ActionError("pl.guild_admin_only");
    }
    const state = musicOf(ctx).state(ctx.guildId);
    const tracks = [state?.queue.current, ...(state?.queue.upcoming ?? [])].filter((x): x is QueueTrack => !!x && !!x.uri).slice(0, MAX_PLAYLIST_TRACKS);
    if (tracks.length === 0) throw new ActionError("pl.empty_queue");
    const sameOwner = input.scope === "user" ? eq(musicPlaylists.ownerUserId, ctx.actorId) : eq(musicPlaylists.scope, "guild");
    const dup = await ctx.db.select({ id: musicPlaylists.id }).from(musicPlaylists).where(and(eq(musicPlaylists.guildId, ctx.guildId), eq(musicPlaylists.name, input.name), eq(musicPlaylists.scope, input.scope), sameOwner));
    if (dup.length) throw new ActionError("pl.exists", { name: input.name });
    const [pl] = await ctx.db.insert(musicPlaylists).values({ guildId: ctx.guildId, ownerUserId: input.scope === "user" ? ctx.actorId : null, scope: input.scope, name: input.name }).returning();
    await ctx.db.insert(musicPlaylistTracks).values(tracks.map((t, i) => ({ playlistId: pl!.id, position: i, title: t.title, artist: t.author, uri: t.uri!, durationMs: t.lengthMs })));
    await audit(ctx, "playlist.saved", { name: input.name, scope: input.scope, count: tracks.length });
    return { name: input.name, count: tracks.length };
  }
});

export const playlistList = defineAction({
  name: "playlist.list",
  rights: "public",
  input: z.object({}),
  command: "/musik playlists",
  dashboard: "offen",
  async run(ctx) {
    const rows = await ctx.db.select().from(musicPlaylists).where(and(eq(musicPlaylists.guildId, ctx.guildId), or(eq(musicPlaylists.ownerUserId, ctx.actorId), eq(musicPlaylists.scope, "guild")))).orderBy(asc(musicPlaylists.name));
    const out = [];
    for (const r of rows) out.push({ name: r.name, scope: r.scope as "user" | "guild", count: (await tracksOf(ctx, r.id)).length, shareCode: r.shareCode });
    return { playlists: out };
  }
});

export const playlistLoad = defineAction({
  name: "playlist.load",
  rights: "public",
  input: z.object({ name: z.string().trim().min(1).max(60), shuffle: z.boolean().default(false), voiceChannelId: channelId, textChannelId: channelId }),
  command: "/musik playlist-laden",
  dashboard: "offen",
  async run(ctx, input) {
    const music = musicOf(ctx);
    const pl = await findPlaylist(ctx, input.name);
    if (!pl) throw new ActionError("pl.not_found");
    const voiceId = await voiceChannelOf(ctx, input.voiceChannelId);
    const rows = await tracksOf(ctx, pl.id);
    const loaded: QueueTrack[] = [];
    for (let i = 0; i < rows.length; i += 5) {
      const batch = await Promise.all(rows.slice(i, i + 5).map((r) => music.resolve(r.uri, ctx.actorId).then((x) => x.tracks[0] ?? null).catch(() => null)));
      loaded.push(...batch.filter((x): x is QueueTrack => !!x));
    }
    if (loaded.length === 0) throw new ActionError("pl.load_none", { name: pl.name });
    if (input.shuffle) loaded.sort(() => Math.random() - 0.5);
    await music.connect(ctx.guildId, voiceId, input.textChannelId ?? null);
    const { added } = await music.enqueue(ctx.guildId, loaded);
    await audit(ctx, "playlist.loaded", { name: pl.name, count: added });
    return { name: pl.name, count: added };
  }
});

export const playlistDelete = defineAction({
  name: "playlist.delete",
  rights: "public",
  input: z.object({ name: z.string().trim().min(1).max(60) }),
  command: "/musik playlist-loeschen",
  dashboard: "offen",
  async run(ctx, input) {
    const pl = await findPlaylist(ctx, input.name);
    if (!pl) throw new ActionError("pl.not_found");
    if (pl.scope === "guild") {
      const guild = guildOf(ctx);
      const member = await fetchMember(guild, ctx.actorId);
      if (ctx.source !== "dashboard" && !(member && (await isAdminMember(ctx.db, guild, member)))) throw new ActionError("pl.guild_admin_only");
    } else if (pl.ownerUserId !== ctx.actorId) throw new ActionError("pl.not_yours");
    await ctx.db.delete(musicPlaylistTracks).where(eq(musicPlaylistTracks.playlistId, pl.id));
    await ctx.db.delete(musicPlaylists).where(eq(musicPlaylists.id, pl.id));
    await audit(ctx, "playlist.deleted", { name: pl.name });
    return { name: pl.name };
  }
});

const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
function newShareCode(): string {
  return Array.from(randomBytes(8), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

export const playlistShare = defineAction({
  name: "playlist.share",
  rights: "public",
  input: z.object({ name: z.string().trim().min(1).max(60) }),
  command: "/musik playlist-teilen",
  dashboard: "offen",
  async run(ctx, input) {
    const pl = await findPlaylist(ctx, input.name);
    if (!pl) throw new ActionError("pl.not_found");
    if (pl.scope === "user" && pl.ownerUserId !== ctx.actorId) throw new ActionError("pl.not_yours");
    const code = pl.shareCode ?? newShareCode();
    if (!pl.shareCode) await ctx.db.update(musicPlaylists).set({ shareCode: code }).where(eq(musicPlaylists.id, pl.id));
    await audit(ctx, "playlist.shared", { name: pl.name });
    return { name: pl.name, code };
  }
});

export const playlistImport = defineAction({
  name: "playlist.import",
  rights: "public",
  input: z.object({ code: z.string().trim().toLowerCase().min(4).max(20) }),
  command: "/musik playlist-import",
  dashboard: "offen",
  async run(ctx, input) {
    // Share-Codes gelten serverübergreifend: Teilen mit anderen Nutzern und Servern ist der Zweck.
    const [src] = await ctx.db.select().from(musicPlaylists).where(eq(musicPlaylists.shareCode, input.code));
    if (!src) throw new ActionError("pl.code_invalid");
    const rows = await ctx.db.select().from(musicPlaylistTracks).where(eq(musicPlaylistTracks.playlistId, src.id)).orderBy(asc(musicPlaylistTracks.position));
    let name = src.name;
    for (let n = 2; await ctx.db.select({ id: musicPlaylists.id }).from(musicPlaylists).where(and(eq(musicPlaylists.guildId, ctx.guildId), eq(musicPlaylists.ownerUserId, ctx.actorId), eq(musicPlaylists.name, name))).then((r) => r.length > 0); n++) name = `${src.name} (${n})`;
    const [pl] = await ctx.db.insert(musicPlaylists).values({ guildId: ctx.guildId, ownerUserId: ctx.actorId, scope: "user", name }).returning();
    if (rows.length) await ctx.db.insert(musicPlaylistTracks).values(rows.map((r, i) => ({ playlistId: pl!.id, position: i, title: r.title, artist: r.artist, uri: r.uri, durationMs: r.durationMs })));
    await audit(ctx, "playlist.imported", { name, count: rows.length });
    return { name, count: rows.length };
  }
});
