/**
 * Usage: pnpm legacy:import --export <firestore export dir>
 * Imports the old site's accounts and decklists from the Firestore export (`users.json`, `decklists.json`).
 * Run after the card import (it needs the card versions) and again whenever: what is in the database is skipped.
 *
 * - Every user becomes a `legacy_user` row, claimed when its owner first signs in with the same Discord ID.
 *   A decklist whose uploader has no user document (three profiles couldn't be read from the live site) gets
 *   a row too, from the Discord ID in `uploadId` and the `author` name.
 * - Every decklist becomes a public deck owned by its legacy user (`owner_id` stays empty until the claim),
 *   under its Firestore ID, so `/decklist=<id>` redirects to `/decks/<id>`. Its cards are tied to the card version
 *   that was current on the list's date.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { eq, isNotNull } from "drizzle-orm";
import { addCopy, emptyDeck, getFormat, parseDeckText, toList, validate, type StoredEntry } from "@tbld/rules";
import { getDb } from "../src/db";
import { basicArt, card, cardAlias, cardVersion, deck, deckVersion, legacyUser } from "../src/db/schema";
import { findCard } from "../src/lib/cards";

const { values } = parseArgs({ options: { export: { type: "string" } } });
if (!values.export) throw new Error("--export is required");

interface Doc<T> {
  path: string;
  data: T;
}
interface OldUser {
  id: string;
  username: string;
  discordName?: string;
  createdAt?: string;
  tournaments?: unknown[];
}
interface OldDeck {
  author: string;
  body: string;
  createdAt: string;
  description?: string;
  duplex?: boolean;
  stars?: number | string;
  title: string;
  uploadId: string;
}
const read = <T>(file: string) => JSON.parse(readFileSync(join(values.export!, file), "utf8")) as Doc<T>[];
const docId = (d: Doc<unknown>) => d.path.split("/").pop()!;

const db = getDb();

// ── Users ──────────────────────────────────────────────────────────────────────────────
const users = read<OldUser>("users.json");
const legacyByDiscord = new Map<string, string>();
let usersAdded = 0;
for (const u of users) {
  const id = docId(u);
  legacyByDiscord.set(u.data.id, id);
  const joinedAt = u.data.createdAt ? new Date(u.data.createdAt.replace(" ", "T") + "Z") : null;
  const r = await db.insert(legacyUser).values({ id, discordId: u.data.id, username: u.data.username, joinedAt, data: u.data }).onConflictDoNothing().returning({ id: legacyUser.id });
  usersAdded += r.length;
}

const decks = read<OldDeck>("decklists.json");
let synthesized = 0;
for (const d of decks) {
  if (legacyByDiscord.has(d.data.uploadId)) continue;
  const id = `upload:${d.data.uploadId}`;
  legacyByDiscord.set(d.data.uploadId, id);
  const r = await db.insert(legacyUser).values({ id, discordId: d.data.uploadId, username: d.data.author, data: { synthesized: "from a decklist's uploadId and author; the user document could not be exported" } }).onConflictDoNothing().returning({ id: legacyUser.id });
  synthesized += r.length;
}

// ── Cards ──────────────────────────────────────────────────────────────────────────────
const cards = await db.select({ id: card.id, name: card.name }).from(card);
const aliases = await db.select().from(cardAlias);
const cardByName = new Map(cards.map((c) => [c.name, c]));
const nameById = new Map(cards.map((c) => [c.id, c.name]));
for (const a of aliases) if (!cardByName.has(a.name)) cardByName.set(a.name, { id: a.cardId, name: nameById.get(a.cardId)! });
const versions = new Map<number, { id: number; validFrom: string }[]>();
for (const v of await db.select({ id: cardVersion.id, cardId: cardVersion.cardId, no: cardVersion.versionNo, validFrom: cardVersion.validFrom }).from(cardVersion).orderBy(cardVersion.cardId, cardVersion.versionNo)) {
  versions.set(v.cardId, [...(versions.get(v.cardId) ?? []), { id: v.id, validFrom: v.validFrom }]);
}
const arts = new Map((await db.select().from(basicArt)).map((a) => [`${a.cardId}:${a.picture}`, a.id]));

/** The version that was current on `date`; a card newer than the list gets its first version. */
function versionOn(cardId: number, date: string): number | null {
  const list = versions.get(cardId);
  if (!list?.length) return null;
  return ([...list].reverse().find((v) => v.validFrom <= date) ?? list[0]!).id;
}

/**
 * No rule problem apart from cards that have left the pool since: most lists from 2021 to 2024 name a card
 * that was cut or renamed later, and they were legal when written. The deck page still lists those cards.
 */
const legalWhenWritten = (format: string, entries: StoredEntry[]) =>
  !validate(getFormat(format), entries, findCard).problems.some((p) => p.kind === "rule" && !p.text.startsWith("Not in the card pool"));

// ── Decks ──────────────────────────────────────────────────────────────────────────────
const existing = new Set((await db.select({ id: deck.id }).from(deck)).map((d) => d.id));
const unknownNames = new Map<string, number>();
let added = 0;
let illegal = 0;
let withUnknown = 0;

for (const d of decks) {
  const id = docId(d);
  if (existing.has(id)) continue;
  const o = d.data;
  const format = o.duplex ? "duplex" : "standard";
  const date = new Date(o.createdAt);
  const day = o.createdAt.slice(0, 10);

  const lookup = (name: string) => findCard(name) ?? findCard(cardByName.get(name)?.name ?? "");
  const parsed = parseDeckText(o.body, getFormat(format), lookup);
  let state = emptyDeck(format);
  for (const l of parsed.lines) state = addCopy(state, l.name, { section: l.section, category: null }, l.art, l.count);
  const list = toList(state);
  const entries: StoredEntry[] = list.entries.map((e) => {
    const c = cardByName.get(e.name);
    if (!c) return { ...e, cardId: null, cardVersionId: null, basicArtId: null };
    return { ...e, cardId: c.id, cardVersionId: versionOn(c.id, day), basicArtId: e.art ? (arts.get(`${c.id}:${e.art}`) ?? null) : null };
  });
  const unknown = entries.filter((e) => e.cardId === null);
  if (unknown.length) withUnknown++;
  for (const e of unknown) unknownNames.set(e.name, (unknownNames.get(e.name) ?? 0) + 1);
  const legal = legalWhenWritten(format, entries);
  if (!legal) illegal++;

  await db.transaction(async (tx) => {
    await tx.insert(deck).values({
      id,
      ownerId: null,
      legacyOwnerId: legacyByDiscord.get(o.uploadId) ?? null,
      name: o.title.trim().slice(0, 100) || "Untitled",
      format,
      description: o.description ?? "",
      visibility: "public",
      stars: Math.max(0, Math.min(4, parseInt(String(o.stars ?? 0), 10) || 0)),
      legacyId: id,
      createdAt: date,
      updatedAt: date,
    });
    const [v] = await tx.insert(deckVersion).values({ deckId: id, versionNo: 1, categories: list.categories, entries, legal, createdAt: date }).returning({ id: deckVersion.id });
    await tx.update(deck).set({ currentVersionId: v!.id }).where(eq(deck.id, id));
  });
  added++;
}

// Lists imported by an earlier run get the same rule
let relabelled = 0;
for (const r of await db.select({ id: deckVersion.id, format: deck.format, entries: deckVersion.entries, legal: deckVersion.legal }).from(deck).innerJoin(deckVersion, eq(deckVersion.id, deck.currentVersionId)).where(isNotNull(deck.legacyId))) {
  const legal = legalWhenWritten(r.format, r.entries);
  if (legal !== r.legal) {
    await db.update(deckVersion).set({ legal }).where(eq(deckVersion.id, r.id));
    relabelled++;
  }
}

console.log(`users: ${usersAdded} added of ${users.length}, ${synthesized} more from decklist uploaders`);
console.log(`decks: ${added} added of ${decks.length}; ${illegal} not legal even by that rule; ${withUnknown} with cards the pool doesn't know; ${relabelled} relabelled`);
const top = [...unknownNames].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([n, c]) => `${n} (${c})`);
console.log(`unknown card names: ${unknownNames.size}${top.length ? `, most used: ${top.join(", ")}` : ""}`);
process.exit(0);
