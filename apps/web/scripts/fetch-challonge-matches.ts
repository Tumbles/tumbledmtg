/**
 * Usage: CHALLONGE_API_KEY=… pnpm challonge:fetch --dir <live-data/tournaments> --out <matches dir>
 * Downloads the matches and participants of each old Challonge tournament (the backup has final ranks only) with the
 * old site's Challonge API key (in the old Firebase project's functions config). One file per tournament, `<id>.json`
 * with `{ matches, participants }`; tournaments already downloaded are skipped. Then run `pnpm challonge:import`.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { dir: { type: "string" }, out: { type: "string" } } });
const key = process.env.CHALLONGE_API_KEY;
if (!values.dir || !values.out || !key) throw new Error("--dir, --out and CHALLONGE_API_KEY are required");
mkdirSync(values.out, { recursive: true });

const get = async (path: string) => {
  const res = await fetch(`https://api.challonge.com/v1/${path}.json?api_key=${encodeURIComponent(key)}`);
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as { match?: unknown; participant?: unknown }[];
};

let done = 0, skipped = 0;
for (const file of readdirSync(values.dir).filter((f) => f.endsWith(".json")).sort()) {
  const raw = JSON.parse(readFileSync(join(values.dir, file), "utf8")) as { tournament: { tournament?: { id: number } } & { id?: number } };
  const id = (raw.tournament.tournament ?? raw.tournament).id;
  const target = join(values.out, `${id}.json`);
  if (existsSync(target)) { skipped++; continue; }
  const matches = (await get(`tournaments/${id}/matches`)).map((m) => m.match);
  const participants = (await get(`tournaments/${id}/participants`)).map((p) => p.participant);
  writeFileSync(target, JSON.stringify({ matches, participants }));
  console.log(`${id}: ${matches.length} matches, ${participants.length} participants`);
  done++;
  await new Promise((r) => setTimeout(r, 500));
}
console.log(`Downloaded ${done} tournaments (${skipped} already there).`);
