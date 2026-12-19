import type { Client } from "discord.js";
import type { Db } from "@zdc/db";
import type { MusicService } from "./music/service.js";

/** Gemeinsame Dienste des Bot-Prozesses. */
export interface App {
  db: Db;
  client: Client;
  music: MusicService;
}
