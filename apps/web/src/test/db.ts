import { migrate } from "drizzle-orm/node-postgres/migrator";
import { sql } from "drizzle-orm";

/** Points the app at TEST_DATABASE_URL and gives it an empty, fully migrated schema. */
export async function resetTestDb() {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  const { getDb } = await import("@/db");
  const db = getDb();
  await db.execute(sql`drop schema public cascade; drop schema if exists drizzle cascade; create schema public;`);
  await migrate(db, { migrationsFolder: new URL("../../drizzle", import.meta.url).pathname });
  return db;
}

export async function closeTestDb() {
  await (globalThis as { pool?: { end(): Promise<void> } }).pool?.end();
}
