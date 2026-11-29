/**
 * One-time backfill of the card history from the TumbledMTG-Cockatrice repository (github.com/OKThomas1/TumbledMTG-Cockatrice).
 *
 *   git clone --filter=blob:none --no-checkout https://github.com/OKThomas1/TumbledMTG-Cockatrice.git <repo>
 *   pnpm cards:backfill --repo <repo> --forge <TBLD_forge dir> --java <java> [--work <dir>] [--current <cards.json>]
 *                       [--renames-out <file>] [--dry-run] [--no-pictures]
 *   pnpm cards:import --cards <cards.json> --pictures <forge>/forge-gui/res/tbld/pics --renames <file>
 *
 * Walks the first-parent history of origin/auto (the published states), takes the card and token XML of each state
 * that differs from the one before, and records the changes with `importCards(…, { source: "backfill", date })`,
 * oldest first, into an empty card table. The current import comes after it.
 *
 * Pictures: every version gets the picture of its own state. The picture files of all states (data/pics/CUSTOM) are
 * fetched from the repository's history by blob ID, shrunk by ConvertPictures.java exactly as TBLD_forge's TbldPool
 * does (so the same source gives the same bytes) and stored as <sha256>.png in PICTURES_DIR. A picture that
 * TBLD_forge's JPEG was made from is not fetched: that JPEG is used (pictures.txt names the source folder and file; the
 * bytes are in the local clone of the `auto` branch and in Brett's "Next Patch" folder). Pictures with the same
 * pixels but different file bytes (a re-saved PNG) end up as the same JPEG, so they start no new version.
 * TBLD_forge is only read.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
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
    work: { type: "string" },
    java: { type: "string", default: process.env.JAVA ?? "java" },
    "no-pictures": { type: "boolean", default: false },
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

type Resolver = (blob: string, file: string) => PictureRef | null;

/** The other arts of a basic land are not listed in the history, so their pictures aren't needed. */
const NUMBERED_BASIC = /^(?:Plains|Island|Swamp|Mountain|Forest|Wastes)(\d+)$/;

function cardsOf(snap: Snapshot, pictureOf: Resolver) {
  const blobOf = (name: string) => snap.pictures.get(pictureKey(name));
  const { file, warnings } = buildCards({
    cards: parseCockatriceXml(blobText(snap.cardsBlob), { tokens: false }),
    tokens: parseCockatriceXml(blobText(snap.tokensBlob), { tokens: true }),
    status: new Map(),
    generatedAt: snap.date,
    picture: (fileName) => {
      const name = fileName.slice(5, -4);
      const art = name.match(NUMBERED_BASIC);
      const blob = blobOf(name);
      return blob && (!art || art[1] === "1") ? pictureOf(blob, fileName) : null;
    },
  });
  const cards: SiteCard[] = file.cards.map((c) => {
    if (!BASIC.test(c.name)) return c;
    // A basic land's picture is its first art (the unnumbered file, else number 1)
    const first = blobOf(c.name) ? c.name : `${c.name}1`;
    const blob = blobOf(first);
    const ref = blob ? pictureOf(blob, `TBLD ${first}.jpg`) : null;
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

// ── Pictures ───────────────────────────────────────────────────────────────────────────
const work = resolve(values.work ?? join(repo, "..", "picture-work"));
const srcDir = join(work, "src");
const jpgDir = join(work, "jpg");
const forgePics = join(forge, "forge-gui/res/tbld/pics");
/** SHA-256 → the JPEG file to put in PICTURES_DIR */
const placed = new Map<string, string>();
const shaOfBlob = new Map<string, string>();

function pictureOf(blob: string, file: string): PictureRef | null {
  const ref = known.get(blob);
  if (ref) {
    placed.set(ref.picture, join(forgePics, ref.pictureFile));
    return ref;
  }
  if (values["no-pictures"]) return null;
  const jpg = join(jpgDir, `${blob}.jpg`);
  if (!existsSync(jpg)) return null;
  let sha = shaOfBlob.get(blob);
  if (!sha) shaOfBlob.set(blob, (sha = sha256(readFileSync(jpg))));
  placed.set(sha, jpg);
  return { picture: sha, pictureFile: file };
}

/** Writes each blob (a picture of some old state) to <srcDir>/<blob>.bin; the ones that failed to download are listed. */
function fetchBlobs(blobs: string[]) {
  mkdirSync(srcDir, { recursive: true });
  const todo = blobs.filter((b) => !existsSync(join(srcDir, `${b}.bin`)) && !existsSync(join(jpgDir, `${b}.jpg`)));
  console.log(`${blobs.length} pictures of old states to fetch, ${todo.length} not here yet`);
  const batchSize = 100;
  for (let i = 0; i < todo.length; i += batchSize) {
    const batch = todo.slice(i, i + batchSize);
    git(["fetch", "-q", "origin", "--no-tags", "--filter=blob:none", ...batch]);
    const out = execFileSync("git", ["-C", repo, "cat-file", "--batch"], { input: batch.join("\n") + "\n", maxBuffer: 1024 * 1024 * 1024 });
    let pos = 0;
    while (pos < out.length) {
      const nl = out.indexOf(10, pos);
      const [id, kind, size] = out.subarray(pos, nl).toString().split(" ");
      if (kind !== "blob") {
        console.log(`missing: ${id}`);
        pos = nl + 1;
        continue;
      }
      writeFileSync(join(srcDir, `${id}.bin`), out.subarray(nl + 1, nl + 1 + Number(size)));
      pos = nl + 1 + Number(size) + 1;
    }
    if ((i / batchSize) % 10 === 9 || i + batchSize >= todo.length) console.log(`  fetched ${Math.min(i + batchSize, todo.length)} of ${todo.length}`);
  }
}

if (!values["no-pictures"]) {
  // Which pictures do the states use? A first pass over all of them, with no pictures.
  const needed = new Set<string>();
  for (const snap of snaps) cardsOf(snap, (blob) => (needed.add(blob), null));
  const unknown = [...needed].filter((b) => !known.has(b));
  console.log(`${needed.size} different pictures are used; ${needed.size - unknown.length} are files TBLD_forge's JPEGs came from`);
  fetchBlobs(unknown);
  console.log(execFileSync(values.java!, [fileURLToPath(new URL("./ConvertPictures.java", import.meta.url)), srcDir, jpgDir], { encoding: "utf8", maxBuffer: 64 << 20 }).split("\n").slice(-30).join("\n"));
  rmSync(srcDir, { recursive: true, force: true });
}

let previous: SiteCard[] = [];
const allRenames: Record<string, string> = {};
for (const snap of snaps) {
  const { cards, skipped } = cardsOf(snap, pictureOf);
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

if (!values["dry-run"]) {
  const dest = resolve(process.env.PICTURES_DIR ?? "./pictures");
  mkdirSync(dest, { recursive: true });
  let copied = 0;
  for (const [sha, src] of placed) {
    const to = join(dest, `${sha}.png`);
    if (!existsSync(to)) {
      copyFileSync(src, to);
      copied++;
    }
  }
  console.log(`${placed.size} pictures are used by old versions, ${copied} copied to ${dest}`);
}

if (values.current) {
  const current = (JSON.parse(readFileSync(values.current, "utf8")) as { cards: SiteCard[] }).cards;
  const renames = detectRenames(previous, current);
  const gone = previous.filter((c) => !current.some((x) => x.name === c.name) && !(c.name in renames));
  console.log(`since the last state: ${Object.keys(renames).length} renames found, ${gone.length} cards left the pool (${gone.slice(0, 12).map((c) => c.name).join(", ")}…)`);
  if (values["renames-out"]) writeFileSync(values["renames-out"], JSON.stringify(renames, null, 1) + "\n");
}
process.exit(0);
