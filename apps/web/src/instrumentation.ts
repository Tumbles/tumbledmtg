/**
 * When the server starts: applies pending database migrations when RUN_MIGRATIONS=true (production compose
 * sets it), and starts the tournament timer (TOURNAMENT_TICK=off turns it off).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const node = await import("./instrumentation-node");
  if (process.env.RUN_MIGRATIONS === "true") await node.runMigrations();
  if (process.env.TOURNAMENT_TICK !== "off") node.startTournamentTimer();
}
