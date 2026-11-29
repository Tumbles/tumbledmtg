import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { getDb } from "@/db";

export async function runMigrations() {
  const folder = process.env.MIGRATIONS_DIR ?? path.join(/*turbopackIgnore: true*/ process.cwd(), "drizzle");
  await migrate(getDb(), { migrationsFolder: folder });
  console.log("[db] migrations applied");
}

/** Every 15 seconds: weekly tournaments are created, tournaments start, rounds are paired (lib/tournaments.ts). */
export function startTournamentTimer() {
  const g = globalThis as unknown as { tournamentTimer?: ReturnType<typeof setInterval> };
  if (g.tournamentTimer) return;
  g.tournamentTimer = setInterval(() => {
    void import("@/lib/tournaments").then(({ tournamentTick }) => tournamentTick(getDb())).catch((e) => console.error("tournament tick", e));
  }, 15_000);
}
