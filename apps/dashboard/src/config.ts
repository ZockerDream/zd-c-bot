import { optionalEnv, requireEnv } from "@zdc/shared";

export interface Config {
  publicUrl: string;
  trustProxy: boolean;
  port: number;
  sessionSecret: string;
  botInternalSecret: string;
  botInternalUrl: string;
}

/** Bricht mit klarer Meldung ab, wenn PUBLIC_URL fehlt oder nicht mit https:// beginnt (HTTPS ist Pflicht). */
export function loadConfig(): Config {
  const publicUrl = requireEnv("PUBLIC_URL").replace(/\/+$/, "");
  if (!publicUrl.startsWith("https://")) {
    throw new Error(`PUBLIC_URL muss mit https:// beginnen (aktuell: ${publicUrl}). Das Dashboard ist nur über HTTPS nutzbar.`);
  }
  return {
    publicUrl,
    trustProxy: optionalEnv("TRUST_PROXY", "true") === "true",
    port: Number(optionalEnv("PORT", "3000")),
    sessionSecret: requireEnv("SESSION_SECRET"),
    botInternalSecret: requireEnv("BOT_INTERNAL_SECRET"),
    botInternalUrl: optionalEnv("BOT_INTERNAL_URL", "http://bot:3001")
  };
}
