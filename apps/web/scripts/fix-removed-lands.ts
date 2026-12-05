/**
 * Usage: pnpm decks:fix-removed-lands — old decklists split into "Stuff" and "Lands" before removed lands were known:
 * moves lands that have left the pool (src/lib/removed-lands.json) from "Stuff" into "Lands" in each old deck's current version.
 * Saved as a new deck version; decks with nothing to move are untouched. Safe to run again.
 */
import { eq, isNotNull } from "drizzle-orm";
import { getDb } from "../src/db";
import { deck, deckVersion } from "../src/db/schema";
import { removedLands, findCard } from "../src/lib/cards";

const db = getDb();
let changed = 0;
let moved = 0;
for (const d of await db.select().from(deck).where(isNotNull(deck.legacyId))) {
  if (d.deletedAt || d.currentVersionId == null) continue;
  const [v] = await db.select().from(deckVersion).where(eq(deckVersion.id, d.currentVersionId));
  const cats = v?.categories.main;
  if (!v || !cats) continue;
  const lands = cats.indexOf("Lands");
  const stuff = cats.indexOf("Stuff");
  if (lands < 0) continue;
  const todo = v.entries.filter((e) => e.section === "main" && (e.category === stuff || e.category == null) && e.category !== lands && !findCard(e.name) && removedLands.has(e.name.toLowerCase()));
  if (!todo.length) continue;
  const next = v.entries.map((e) => (todo.includes(e) ? { ...e, category: lands } : e));
  // Positions inside "Lands" stay as they were; append the moved cards after the lands already there
  let pos = Math.max(-1, ...next.filter((e) => e.section === "main" && e.category === lands && !todo.includes(e)).map((e) => e.position)) + 1;
  for (const e of next.filter((e) => todo.some((t) => t.name === e.name && t.section === e.section))) e.position = pos++;
  const last = (await db.select({ n: deckVersion.versionNo }).from(deckVersion).where(eq(deckVersion.deckId, d.id)).orderBy(deckVersion.versionNo)).at(-1);
  const [nv] = await db.insert(deckVersion).values({ deckId: d.id, versionNo: (last?.n ?? v.versionNo) + 1, categories: v.categories, entries: next, legal: v.legal }).returning({ id: deckVersion.id });
  await db.update(deck).set({ currentVersionId: nv!.id }).where(eq(deck.id, d.id));
  changed++;
  moved += todo.length;
}
console.log(`${changed} decks changed, ${moved} entries moved to Lands.`);
process.exit(0);
