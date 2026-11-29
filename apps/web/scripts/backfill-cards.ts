/**
 * One-time backfill of the card history from the TumbledMTG-Cockatrice repository (github.com/OKThomas1/TumbledMTG-Cockatrice).
 *
 *   git clone --filter=blob:none --no-checkout https://github.com/OKThomas1/TumbledMTG-Cockatrice.git <repo>
 *   pnpm cards:backfill --repo <repo> --forge <TBLD_forge dir> [--current <cards.json>] [--renames-out <file>] [--dry-run]
 *   pnpm cards:import --cards <cards.json> --pictures <forge>/forge-gui/res/tbld/pics --renames <file>
 *
 * Walks the first-parent history of origin/auto (the published states), takes the card and token XML of each state
 * that differs from the one before, and records the changes with `importCards(…, { source: "backfill", date })`,
 * oldest first, into an empty card table. The current import comes after it.
 *
 * Pictures: an old picture is only known when it has the same bytes as the file that TBLD_forge's JPEG was made from
 * (pictures.txt names the source folder and file; the bytes are in the local clone of the repository's `auto` branch
 * and in Brett's "Next Patch" folder). Then the version shows that JPEG and a later import sees the same picture.
 * Any other old picture is left empty: changing between two of those starts no version, because there is nothing
 * to show of it (the 2022 reorganisation of the picture folders would otherwise make a version of every card).
 * TBLD_forge is only read.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { sql } from "drizzle-orm";
import { parseCockatriceXml, pictureKey } from "@tbld/cards/cockatrice";
import { buildCards, type PictureRef } from "@tbld/cards/pool";
import type { SiteCard } from "@tbld/cards";
import { gameHash } from "@tbld/cards/versioning";
import { getDb } from "../src/db";
import { importCards } from "../src/lib/card-import";

const { values } = parseArgs({
  options: {
    repo: { type: "string" },
    ref: { type: "string", default: "origin/auto" },
    forge: { type: "string" },
    current: { type: "string" },
    "renames-out": { type: "string" },
    "dry-run": { type: "boolean", default: false },
  },
});
if (!values.repo || !values.forge) throw new Error("--repo and --forge are required");
const repo = resolve(values.repo);
const forge = resolve(values.forge);

const git = (args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 512 << 20 });

// ── What TBLD_forge's JPEGs were made from ─────────────────────────────────────────────
const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const sha1 = (b: Buffer) => createHash("sha1").update(b).digest("hex");
const gitBlobId = (b: Buffer) => sha1(Buffer.concat([Buffer.from(`blob ${b.length}\0`), b]));

/** Git blob id of a source picture → the pool's JPEG of it. */
function sourcePictures(): Map<string, PictureRef> {
  const out = new Map<string, PictureRef>();
  // sources.properties: pictures=<folder>;<folder>, and a manifest source reads "<folder name>/<file>"
  const props = readFileSync(join(forge, "tbld-pool/sources.properties"), "utf8").match(/^pictures=(.*)$/m)?.[1] ?? "";
  const folders = new Map(props.split(";").map((d) => [basename(d.trim()), d.trim()] as const));
  const manifest = readFileSync(join(forge, "tbld-pool/pictures.txt"), "utf8").split(/\r?\n/).filter(Boolean);
  for (const line of manifest) {
    const [target, source, hash] = line.split("\t");
    const slash = source?.indexOf("/") ?? -1;
    const folder = source && slash > 0 ? folders.get(source.slice(0, slash)) : undefined;
    if (!target || !source || !folder || !hash) continue;
    const src = join(folder, source.slice(slash + 1));
    const jpg = join(forge, "forge-gui/res/tbld/pics", target);
    if (!existsSync(src) || !existsSync(jpg)) continue;
    const bytes = readFileSync(src);
    if (!sha1(bytes).startsWith(hash.split("/")[0]!)) continue; // the JPEG was made from another version of the file
    out.set(gitBlobId(bytes), { picture: sha256(readFileSync(jpg)), pictureFile: target });
  }
  return out;
}

// ── The published states ───────────────────────────────────────────────────────────────
interface Snapshot {
  commit: string;
  date: string;
  cardsBlob: string;
  tokensBlob: string;
  /** pictureKey(card name) → git blob id of its picture */
  pictures: Map<string, string>;
}

const CARDS_PATHS = ["data/customsets/tumbled-mtg-cards.xml", "TumbledMTG/data/customsets/tumbled-mtg-cards.xml"];
const TOKENS_PATHS = ["data/tokens.xml", "TumbledMTG/data/tokens.xml"];
const PICTURE_PATH = /^(?:TumbledMTG\/)?data\/pics\/CUSTOM\/(?:.*\/)?([^/]+)\.(png|jpe?g)$/i;

function pictureName(base: string): string {
  const em = base.match(/^!Player (\w+) Emblem$/);
  return em ? `Player ${em[1]}` : base.replace(/^TBLD /, "");
}

function snapshots(): Snapshot[] {
  const commits = git(["log", "--first-parent", "--reverse", "--format=%H|%ad", "--date=short", values.ref!]).split("\n").filter(Boolean);
  const out: Snapshot[] = [];
  let lastKey = "";
  let lastDate = "";
  for (const line of commits) {
    const [commit, authored] = line.split("|") as [string, string];
    const tree = new Map<string, string>();
    const pictures = new Map<string, { blob: string; png: boolean }>();
    for (const entry of git(["ls-tree", "-r", "-z", commit]).split("\0")) {
      const m = entry.match(/^\d+ blob ([0-9a-f]{40})\t(.*)$/s);
      if (!m) continue;
      tree.set(m[2]!, m[1]!);
      const p = m[2]!.match(PICTURE_PATH);
      if (p) {
        const key = pictureKey(pictureName(p[1]!));
        const png = p[2]!.toLowerCase() === "png";
        const have = pictures.get(key);
        if (!have || (png && !have.png)) pictures.set(key, { blob: m[1]!, png });
      }
    }
    const cardsBlob = CARDS_PATHS.map((p) => tree.get(p)).find(Boolean);
    const tokensBlob = TOKENS_PATHS.map((p) => tree.get(p)).find(Boolean);
    if (!cardsBlob || !tokensBlob) continue;
    const snap: Snapshot = {
      commit,
      date: authored > lastDate ? authored : lastDate, // dates never go backwards
      cardsBlob,
      tokensBlob,
      pictures: new Map([...pictures].map(([k, v]) => [k, v.blob])),
    };
    const key = createHash("sha1")
      .update(cardsBlob + tokensBlob + [...snap.pictures].sort().map(([k, b]) => `${k}:${b}`).join(","))
      .digest("hex");
    if (key === lastKey) continue;
    lastKey = key;
    lastDate = snap.date;
    out.push(snap);
  }
  return out;
}

function prefetch(snaps: Snapshot[]) {
  const blobs = [...new Set(snaps.flatMap((s) => [s.cardsBlob, s.tokensBlob]))];
  console.log(`fetching ${blobs.length} XML files…`);
  for (let i = 0; i < blobs.length; i += 40) git(["fetch", "-q", "origin", "--no-tags", "--filter=blob:none", ...blobs.slice(i, i + 40)]);
}

const blobText = (blob: string) => git(["cat-file", "blob", blob]);

// ── One state as cards ─────────────────────────────────────────────────────────────────
const BASIC = /^(Plains|Island|Swamp|Mountain|Forest|Wastes)$/;

function cardsOf(snap: Snapshot, known: Map<string, PictureRef>) {
  const blobOf = (name: string) => snap.pictures.get(pictureKey(name));
  const { file, warnings } = buildCards({
    cards: parseCockatriceXml(blobText(snap.cardsBlob), { tokens: false }),
    tokens: parseCockatriceXml(blobText(snap.tokensBlob), { tokens: true }),
    status: new Map(),
    generatedAt: snap.date,
    picture: (name) => {
      const blob = blobOf(name.slice(5, -4));
      return (blob && known.get(blob)) || null;
    },
  });
  const cards: SiteCard[] = file.cards.map((c) => {
    if (!BASIC.test(c.name)) return c;
    // A basic land's picture is its first art (the unnumbered file, else number 1); the other arts are not listed
    const blob = blobOf(c.name) ?? blobOf(`${c.name}1`);
    const ref = blob ? known.get(blob) : undefined;
    return { ...c, basicVersions: undefined, picture: ref?.picture ?? null, pictureFile: ref?.pictureFile ?? null };
  });
  return { cards, skipped: warnings.filter((w) => w.includes("unreadable")).length };
}

/** A card that vanished and one that appeared with the same game fields in the same step is a rename. */
function detectRenames(before: readonly SiteCard[], after: readonly SiteCard[]): Record<string, string> {
  const had = new Set(before.map((c) => c.name));
  const has = new Set(after.map((c) => c.name));
  const group = (cards: readonly SiteCard[]) => {
    const m = new Map<string, SiteCard[]>();
    for (const c of cards) m.set(gameHash(c), [...(m.get(gameHash(c)) ?? []), c]);
    return m;
  };
  const removed = group(before.filter((c) => !has.has(c.name)));
  const added = group(after.filter((c) => !had.has(c.name)));
  const out: Record<string, string> = {};
  for (const [hash, gone] of removed) {
    const came = added.get(hash);
    if (gone.length === 1 && came?.length === 1) out[gone[0]!.name] = came[0]!.name;
  }
  return out;
}

// ── Run ────────────────────────────────────────────────────────────────────────────────
const known = sourcePictures();
console.log(`${known.size} source pictures that TBLD_forge's JPEGs were made from`);
const snaps = snapshots();
console.log(`${snaps.length} states, ${snaps[0]?.date} to ${snaps.at(-1)?.date}`);
if (!values["dry-run"]) {
  const db = getDb();
  const { rows } = await db.execute<{ n: string }>(sql`select count(*) as n from card`);
  if (Number(rows[0]!.n) > 0) throw new Error("The card table isn't empty: a backfill goes first.");
}
prefetch(snaps);

let previous: SiteCard[] = [];
const allRenames: Record<string, string> = {};
for (const snap of snaps) {
  const { cards, skipped } = cardsOf(snap, known);
  const renames = detectRenames(previous, cards);
  Object.assign(allRenames, renames);
  if (values["dry-run"]) {
    console.log(snap.date, snap.commit.slice(0, 7), `${cards.length} cards`, skipped ? `(${skipped} with unreadable costs)` : "", Object.keys(renames).length ? `${Object.keys(renames).length} renames` : "");
  } else {
    const r = await importCards(getDb(), cards, { date: snap.date, source: "backfill", renames });
    console.log(snap.date, snap.commit.slice(0, 7), `${cards.length} cards`, r, skipped ? `(${skipped} with unreadable costs)` : "");
  }
  previous = cards;
}

if (values.current) {
  const current = (JSON.parse(readFileSync(values.current, "utf8")) as { cards: SiteCard[] }).cards;
  const renames = detectRenames(previous, current);
  const gone = previous.filter((c) => !current.some((x) => x.name === c.name) && !(c.name in renames));
  console.log(`since the last state: ${Object.keys(renames).length} renames found, ${gone.length} cards left the pool (${gone.slice(0, 12).map((c) => c.name).join(", ")}…)`);
  if (values["renames-out"]) writeFileSync(values["renames-out"], JSON.stringify(renames, null, 1) + "\n");
}
process.exit(0);
