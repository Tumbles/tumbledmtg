/**
 * Usage: pnpm decks:split-lands — one-time: a deck whose whole maindeck sits in one category (or none) gets two, "Stuff" and "Lands".
 * Lands are cards with Land in the type line (the front face's, for a double-faced card). Decks with several maindeck categories are skipped.
 * The change is saved as a new deck version, since versions are never edited.
 */
import { eq } from "drizzle-orm";
import type { StoredEntry } from "@tbld/rules";
import { getDb } from "../src/db";
import { deck, deckVersion } from "../src/db/schema";
import { findCard } from "../src/lib/cards";

const isLand = (name: string) => /\bland\b/i.test((findCard(name)?.typeLine ?? "").split("//")[0]!);

const db = getDb();
let changed = 0;
for (const d of await db.select().from(deck)) {
  if (d.deletedAt || d.currentVersionId == null) continue;
  const [v] = await db.select().from(deckVersion).where(eq(deckVersion.id, d.currentVersionId));
  if (!v) continue;
  const main = v.entries.filter((e) => e.section === "main");
  if (!main.length || new Set(main.map((e) => e.category)).size > 1) continue;
  const ordered = [...main].sort((a, b) => a.position - b.position);
  const next: StoredEntry[] = v.entries.filter((e) => e.section !== "main");
  for (const [category, land] of [[0, false], [1, true]] as const) {
    ordered.filter((e) => isLand(e.name) === land).forEach((e, position) => next.push({ ...e, category, position }));
  }
  const last = (await db.select({ n: deckVersion.versionNo }).from(deckVersion).where(eq(deckVersion.deckId, d.id)).orderBy(deckVersion.versionNo)).at(-1);
  const n = last?.n ?? v.versionNo;
  const [nv] = await db.insert(deckVersion).values({ deckId: d.id, versionNo: n + 1, categories: { ...v.categories, main: ["Stuff", "Lands"] }, entries: next, legal: v.legal }).returning({ id: deckVersion.id });
  await db.update(deck).set({ currentVersionId: nv!.id }).where(eq(deck.id, d.id));
  changed++;
}
console.log(`${changed} decks changed.`);
process.exit(0);
