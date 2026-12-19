import { Client, Events, GatewayIntentBits, REST, Routes } from "discord.js";
import { createDb, runMigrations } from "@zdc/db";
import { databaseUrl, optionalEnv, requireEnv } from "@zdc/shared";
import { commands } from "./commands/index.js";
import { setupGuild } from "./guild-setup.js";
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
    GatewayIntentBits.GuildMembers, // privilegiert
    GatewayIntentBits.MessageContent, // privilegiert
    GatewayIntentBits.GuildModeration
  ]
});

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
  if (!interaction.isChatInputCommand()) return;
  const command = commands.find((c) => c.data.name === interaction.commandName);
  if (!command) return;
  try {
    await command.execute(interaction);
  } catch (err) {
    console.error(`Befehl ${interaction.commandName} fehlgeschlagen:`, err);
    const msg = { content: "Beim Ausführen ist ein Fehler aufgetreten.", ephemeral: true };
    if (interaction.replied || interaction.deferred) await interaction.followUp(msg);
    else await interaction.reply(msg);
  }
});

await client.login(token);
