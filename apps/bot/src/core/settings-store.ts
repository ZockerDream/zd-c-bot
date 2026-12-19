import { and, eq } from "drizzle-orm";
import { type Db, guildSettings } from "@zdc/db";
import { allOptions, normalizeLocale, type Locale } from "@zdc/shared";

export async function getSetting<T = unknown>(db: Db, guildId: string, key: string): Promise<T> {
  const [row] = await db
    .select()
    .from(guildSettings)
    .where(and(eq(guildSettings.guildId, guildId), eq(guildSettings.key, key)));
  if (row) return row.value as T;
  const def = allOptions().find((o) => o.key === key)?.default;
  return (def ?? null) as T;
}

export async function setSetting(db: Db, guildId: string, key: string, value: unknown, updatedBy: string): Promise<void> {
  await db
    .insert(guildSettings)
    .values({ guildId, key, value: value as never, updatedBy })
    .onConflictDoUpdate({
      target: [guildSettings.guildId, guildSettings.key],
      set: { value: value as never, updatedAt: new Date(), updatedBy }
    });
}

export async function getLocale(db: Db, guildId: string): Promise<Locale> {
  return normalizeLocale(await getSetting<string>(db, guildId, "language"));
}
