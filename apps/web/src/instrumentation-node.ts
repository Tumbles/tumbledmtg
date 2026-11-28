import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { getDb } from "@/db";

export async function runMigrations() {
  const folder = process.env.MIGRATIONS_DIR ?? path.join(/*turbopackIgnore: true*/ process.cwd(), "drizzle");
  await migrate(getDb(), { migrationsFolder: folder });
  console.log("[db] migrations applied");
}
