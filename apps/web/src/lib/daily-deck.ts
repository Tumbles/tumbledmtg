import { createHash } from "node:crypto";
import { and, eq, gte, lt } from "drizzle-orm";
import type { StoredEntry } from "@tbld/rules";
import type { Db } from "@/db";
import { dailyDeck, deck, deckVersion } from "@/db/schema";

/** A deck is left out if its main deck has this many cards in common with one shown in the previous four days. */
export const SHARED_LIMIT = 40;

function mainCounts(entries: readonly StoredEntry[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of entries) if (e.section === "main") out.set(e.name, (out.get(e.name) ?? 0) + e.count);
  return out;
}

/** Cards two main decks have in common, counted by copies: 2 Islands against 4 Islands is 2. */
export function sharedCards(a: readonly StoredEntry[], b: readonly StoredEntry[]): number {
  const other = mainCounts(b);
  return [...mainCounts(a)].reduce((n, [name, count]) => n + Math.min(count, other.get(name) ?? 0), 0);
}

const roll = (s: string) => createHash("sha1").update(s).digest().readUInt32BE(0);

/**
 * The roll for a day. About three days in four draw from the main pool; the rest from the main pool plus every other 2-star deck.
 * `recent` decks (too close to one shown lately) are skipped; when that leaves nothing in the main pool, the wider pool is used.
 */
export function rollDailyDeck(day: number, main: readonly string[], twoStar: readonly string[], recent: ReadonlySet<string>): string | null {
  const wide = [...new Set([...main, ...twoStar])];
  const pools = roll(`pool:${day}`) % 4 === 0 ? [wide] : [main, wide];
  const candidates = pools.map((p) => p.filter((id) => !recent.has(id))).find((p) => p.length) ?? wide;
  return [...candidates].sort((a, b) => roll(`${day}:${a}`) - roll(`${day}:${b}`))[0] ?? null;
}

/**
 * The day's deck: the one already recorded for the day, else a new roll that is then recorded.
 * `decks` are the public decks' cards. A recorded deck that is no longer among them is replaced.
 */
export async function dailyDeckId(db: Db, day: number, main: readonly string[], twoStar: readonly string[], decks: ReadonlyMap<string, readonly StoredEntry[]>): Promise<string | null> {
  const recorded = async () => (await db.select().from(dailyDeck).where(eq(dailyDeck.day, day)))[0]?.deckId;
  const had = await recorded();
  if (had && decks.has(had)) return had;
  // What was shown on the previous four days, also if it has since left the public list
  const shown = await db.select({ id: deck.id, entries: deckVersion.entries }).from(dailyDeck)
    .innerJoin(deck, eq(deck.id, dailyDeck.deckId)).innerJoin(deckVersion, eq(deckVersion.id, deck.currentVersionId))
    .where(and(gte(dailyDeck.day, day - 4), lt(dailyDeck.day, day)));
  const blocked = new Set([...decks].filter(([id, entries]) => shown.some((s) => s.id === id || sharedCards(entries, s.entries) >= SHARED_LIMIT)).map(([id]) => id));
  const id = rollDailyDeck(day, main, twoStar, blocked);
  if (!id) return null;
  // Two visitors can roll at once: the first record stands
  if (had) await db.update(dailyDeck).set({ deckId: id }).where(eq(dailyDeck.day, day));
  else await db.insert(dailyDeck).values({ day, deckId: id }).onConflictDoNothing();
  return (await recorded()) ?? id;
}
