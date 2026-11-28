import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { pool?: Pool };

function pool(): Pool {
  // `next build` imports this module without a database; pg only connects on the first query.
  const url = process.env.DATABASE_URL ?? (process.env.NEXT_PHASE === "phase-production-build" ? "postgres://build@localhost/build" : undefined);
  if (!url) throw new Error("DATABASE_URL is not set");
  return (globalForDb.pool ??= new Pool({ connectionString: url, max: 10 }));
}

let cached: ReturnType<typeof create> | undefined;
function create() {
  return drizzle(pool(), { schema });
}

/** Created on first use, so `next build` works without a database. */
export function getDb() {
  return (cached ??= create());
}
export type Db = ReturnType<typeof getDb>;
export { schema };
