import { createHash } from "node:crypto";
import { desc, eq, lt } from "drizzle-orm";
import type { Db } from "@/db";
import { dailyDeck } from "@/db/schema";

const roll = (s: string) => createHash("sha1").update(s).digest().readUInt32BE(0);

/**
 * The roll for a day. About three days in four draw from the main pool; the rest from the main pool plus every other 2-star deck.
 * A deck shown in the last four days is skipped; when that leaves nothing in the main pool, the wider pool is used.
 */
export function rollDailyDeck(day: number, main: readonly string[], twoStar: readonly string[], recent: ReadonlySet<string>): string | null {
  const wide = [...new Set([...main, ...twoStar])];
  const pools = roll(`pool:${day}`) % 4 === 0 ? [wide] : [main, wide];
  const candidates = pools.map((p) => p.filter((id) => !recent.has(id))).find((p) => p.length) ?? wide;
  return [...candidates].sort((a, b) => roll(`${day}:${a}`) - roll(`${day}:${b}`))[0] ?? null;
}

/**
 * The day's deck: the one already recorded for the day, else a new roll that is then recorded.
 * A recorded deck that is no longer public is replaced.
 */
export async function dailyDeckId(db: Db, day: number, main: readonly string[], twoStar: readonly string[], isPublic: (id: string) => boolean): Promise<string | null> {
  const recorded = async () => (await db.select().from(dailyDeck).where(eq(dailyDeck.day, day)))[0]?.deckId;
  const had = await recorded();
  if (had && isPublic(had)) return had;
  const before = await db.select().from(dailyDeck).where(lt(dailyDeck.day, day)).orderBy(desc(dailyDeck.day)).limit(4);
  const id = rollDailyDeck(day, main, twoStar, new Set(before.map((r) => r.deckId)));
  if (!id) return null;
  // Two visitors can roll at once: the first record stands
  if (had) await db.update(dailyDeck).set({ deckId: id }).where(eq(dailyDeck.day, day));
  else await db.insert(dailyDeck).values({ day, deckId: id }).onConflictDoNothing();
  return (await recorded()) ?? id;
}
