/**
 * Usage: pnpm challonge:import --dir <matches dir>
 * Imports the old Challonge tournaments' matches (from `pnpm challonge:fetch`) as rated matches, then rebuilds all
 * ratings. Run after `legacy:import` and `tournaments:import`; safe to repeat.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { getDb } from "../src/db";
import { importChallongeMatches, type ChallongeMatch, type ChallongeParticipant } from "../src/lib/legacy-matches";
import { recomputeRatings } from "../src/lib/ratings";

const { values } = parseArgs({ options: { dir: { type: "string" } } });
if (!values.dir) throw new Error("--dir is required");

const db = getDb();
let added = 0, skipped = 0;
const unknown = new Set<string>();
for (const file of readdirSync(values.dir).filter((f) => f.endsWith(".json")).sort()) {
  const raw = JSON.parse(readFileSync(join(values.dir, file), "utf8")) as { matches: ChallongeMatch[]; participants: ChallongeParticipant[] };
  const r = await importChallongeMatches(db, Number(file.replace(/\.json$/, "")), raw.participants, raw.matches);
  added += r.added;
  skipped += r.skipped;
  r.unknownPlayers.forEach((n) => unknown.add(n));
}
await recomputeRatings(db);
console.log(`Imported ${added} matches (${skipped} skipped: not finished, byes, or already imported). Ratings rebuilt.`);
if (unknown.size) console.log(`Participants not found in the imported tournaments: ${[...unknown].join(", ")}`);
process.exit(0);
