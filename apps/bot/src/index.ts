import { Client, Events, GatewayIntentBits, Partials, REST, Routes } from "discord.js";
import { createDb, runMigrations } from "@zdc/db";
import { databaseUrl, optionalEnv, requireEnv } from "@zdc/shared";
import type { App } from "./app.js";
import { commands, handlers } from "./commands/index.js";
import { registerMemberEvents } from "./events/members.js";
import { registerAutoRoles, registerAutomod } from "./events/automod.js";
import { setupGuild } from "./guild-setup.js";
import { MusicService } from "./music/service.js";
import { startInternalApi } from "./internal-api.js";

const token = requireEnv("DISCORD_TOKEN");
const clientId = requireEnv("CLIENT_ID");
const internalSecret = requireEnv("BOT_INTERNAL_SECRET");
const devGuildId = optionalEnv("DEV_GUILD_ID", "");

await runMigrations(databaseUrl());
const { db } = createDb(databaseUrl());

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildMembers, // privilegiert
    GatewayIntentBits.MessageContent, // privilegiert
    GatewayIntentBits.GuildModeration
  ],
  // Für Reaktionsrollen und Nachrichten-Logs, die nicht im Cache liegen.
  partials: [Partials.Message, Partials.Reaction, Partials.User, Partials.GuildMember, Partials.Channel]
});
const music = new MusicService(client, db, {
  host: optionalEnv("LAVALINK_HOST", "lavalink"),
  port: Number(optionalEnv("LAVALINK_PORT", "2333")),
  password: requireEnv("LAVALINK_PASSWORD"),
  defaultVolume: Number(optionalEnv("DEFAULT_VOLUME", "50"))
});
const app: App = { db, client, music };
registerMemberEvents(app);
registerAutomod(app);
registerAutoRoles(app);

startInternalApi(internalSecret, 3001, () => client.isReady());

client.once(Events.ClientReady, async (c) => {
  console.log(`Angemeldet als ${c.user.tag}`);
  const rest = new REST().setToken(token);
  const body = commands.map((cmd) => cmd.data.toJSON());
  // Entwicklung: pro Server registrieren (sofort sichtbar). Sonst global.
  const route = devGuildId ? Routes.applicationGuildCommands(clientId, devGuildId) : Routes.applicationCommands(clientId);
  await rest.put(route, { body });
  for (const guild of c.guilds.cache.values()) {
    await setupGuild(db, guild).catch((err) => console.error(`Setup für ${guild.id} fehlgeschlagen:`, err));
  }
});

client.on(Events.GuildCreate, (guild) => {
  setupGuild(db, guild).catch((err) => console.error(`Setup für ${guild.id} fehlgeschlagen:`, err));
});

client.on(Events.InteractionCreate, async (interaction) => {
  console.log(`Interaktion: typ=${interaction.type} ${interaction.isChatInputCommand() ? interaction.commandName : ''}`);
  try {
    if (interaction.isChatInputCommand()) {
      await commands.find((c) => c.data.name === interaction.commandName)?.execute(interaction, app);
    } else if (interaction.isAutocomplete()) {
      await commands.find((c) => c.data.name === interaction.commandName)?.autocomplete?.(interaction, app);
    } else if (interaction.isMessageComponent()) {
      const [ns, ...parts] = interaction.customId.split(":");
      const h = handlers.find((x) => x.namespace === ns);
      if (h?.component && (interaction.isButton() || interaction.isStringSelectMenu())) await h.component(interaction, parts, app);
    } else if (interaction.isModalSubmit()) {
      const [ns, ...parts] = interaction.customId.split(":");
      await handlers.find((x) => x.namespace === ns)?.modal?.(interaction, parts, app);
    }
  } catch (err) {
    console.error("Unbehandelter Fehler in Interaktion:", err);
  }
});

await client.login(token);
