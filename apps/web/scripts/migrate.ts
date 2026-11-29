import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { getDb } from "../src/db";

await migrate(getDb(), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
console.log("migrations applied");
process.exit(0);
