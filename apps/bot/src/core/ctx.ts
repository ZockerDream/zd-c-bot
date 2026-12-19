import type { Client } from "discord.js";
import type { Db } from "@zdc/db";
import type { MusicService } from "../music/service.js";
import { t as translate, type Locale, type MessageKey } from "@zdc/shared";

export type Source = "command" | "dashboard" | "automod" | "system";

/** Kontext jeder Aktion. Slash-Command und (später) Dashboard bauen ihn und rufen dieselbe Aktion auf. */
export interface Ctx {
  db: Db;
  client: Client;
  guildId: string;
  actorId: string;
  source: Source;
  locale: Locale;
  /** Musik-Dienst. Fehlt in Tests und beim Auto-Mod. */
  music?: MusicService;
  t(key: MessageKey, vars?: Record<string, string | number>): string;
}

export function makeCtx(base: Omit<Ctx, "t">): Ctx {
  return { ...base, t: (key, vars) => translate(base.locale, key, vars) };
}
