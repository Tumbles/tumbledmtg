/**
 * Usage: pnpm cards:import --cards <cards.json> --pictures <dir> [--date YYYY-MM-DD]
 *          [--source import|backfill] [--renames renames.json]
 * Copies each picture to $PICTURES_DIR/<sha256>.png (checking the hash) and records new card versions.
 * In production, sync $PICTURES_DIR to the object storage bucket afterwards.
 */
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { cardsFileSchema, type SiteCard } from "@tbld/cards";
import { getDb } from "../src/db";
import { importCards } from "../src/lib/card-import";

const { values } = parseArgs({
  options: {
    cards: { type: "string" },
    pictures: { type: "string" },
    date: { type: "string", default: new Date().toISOString().slice(0, 10) },
    source: { type: "string", default: "import" },
    renames: { type: "string" },
  },
});
if (!values.cards || !values.pictures) throw new Error("--cards and --pictures are required");
if (values.source !== "import" && values.source !== "backfill") throw new Error("--source must be import or backfill");

const file = cardsFileSchema.parse(JSON.parse(readFileSync(values.cards, "utf8")));
const outDir = process.env.PICTURES_DIR ?? "./pictures";
mkdirSync(outDir, { recursive: true });

function place(hash: string | null, name: string | null, owner: string) {
  if (!hash || !name) return;
  const dest = join(outDir, `${hash}.png`);
  if (existsSync(dest)) return;
  const src = join(values.pictures!, name);
  const actual = createHash("sha256").update(readFileSync(src)).digest("hex");
  if (actual !== hash) throw new Error(`${owner}: ${name} has sha256 ${actual}, cards.json says ${hash}`);
  copyFileSync(src, dest);
}

for (const c of file.cards as SiteCard[]) {
  place(c.picture, c.pictureFile, c.name);
  place(c.backFace?.picture ?? null, c.backFace?.pictureFile ?? null, `${c.name} (back)`);
  for (const t of c.tokens ?? []) place(t.picture, t.pictureFile, `${c.name} (token ${t.name})`);
  for (const v of c.basicVersions ?? []) place(v.picture, v.pictureFile, c.name);
}

const renames = values.renames ? (JSON.parse(readFileSync(values.renames, "utf8")) as Record<string, string>) : undefined;
const result = await importCards(getDb(), file.cards, { date: values.date!, source: values.source, renames });
console.log(result);
process.exit(0);
