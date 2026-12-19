import { createDb, runMigrations } from "@zdc/db";

/** Testdatenbank: eigener Postgres-Container (siehe AGENTS.md, „Testen“). */
export const TEST_URL = process.env.TEST_DATABASE_URL ?? "postgres://test:test@localhost:55432/test";

let migrated = false;
export async function testDb() {
  if (!migrated) {
    await runMigrations(TEST_URL, 5);
    migrated = true;
  }
  return createDb(TEST_URL);
}

let counter = 0;
/** Frische Server-ID pro Test, damit Tests sich nicht beeinflussen. */
export function newGuildId(): string {
  counter += 1;
  return `9${Date.now()}${String(counter).padStart(4, "0")}`;
}
