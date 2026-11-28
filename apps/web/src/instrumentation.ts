/** Applies pending database migrations when the server starts and RUN_MIGRATIONS=true (production compose sets it). */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.RUN_MIGRATIONS === "true") {
    await (await import("./instrumentation-node")).runMigrations();
  }
}
