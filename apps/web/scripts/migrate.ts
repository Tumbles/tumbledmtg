import { migrate } from "drizzle-orm/node-postgres/migrator";
import { getDb } from "../src/db";

await migrate(getDb(), { migrationsFolder: new URL("../drizzle", import.meta.url).pathname });
console.log("migrations applied");
process.exit(0);
