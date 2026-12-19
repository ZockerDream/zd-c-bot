import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import * as schema from "./schema.js";

export * from "./schema.js";
export type Db = ReturnType<typeof createDb>["db"];

export function createDb(url: string) {
  const pool = new Pool({ connectionString: url });
  const db = drizzle(pool, { schema });
  return { db, pool };
}

const MIGRATION_LOCK_ID = 7_300_001;

/**
 * Führt die Migrationen aus. Bot und Dashboard rufen das beim Start auf;
 * ein Advisory-Lock sorgt dafür, dass nur einer gleichzeitig migriert.
 */
export async function runMigrations(url: string, retries = 30): Promise<void> {
  const { db, pool } = createDb(url);
  try {
    let lastError: unknown;
    for (let i = 0; i < retries; i++) {
      try {
        await pool.query("select 1");
        lastError = undefined;
        break;
      } catch (err) {
        lastError = err;
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    if (lastError) throw lastError;

    const client = await pool.connect();
    try {
      await client.query("select pg_advisory_lock($1)", [MIGRATION_LOCK_ID]);
      const folder = fileURLToPath(new URL("../drizzle", import.meta.url));
      await migrate(db, { migrationsFolder: folder });
    } finally {
      await client.query("select pg_advisory_unlock($1)", [MIGRATION_LOCK_ID]).catch(() => {});
      client.release();
    }
  } finally {
    await pool.end();
  }
}
