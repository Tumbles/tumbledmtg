/** Usage: pnpm decks:recompute-legal — sets every deck's current-version legal flag from the rules as they stand now (after cards leave the pool). */
import { eq } from "drizzle-orm";
import { getFormat, validate } from "@tbld/rules";
import { getDb } from "../src/db";
import { deck, deckVersion } from "../src/db/schema";
import { findCard } from "../src/lib/cards";

const db = getDb();
let changed = 0;
for (const r of await db.select({ id: deckVersion.id, format: deck.format, entries: deckVersion.entries, legal: deckVersion.legal }).from(deck).innerJoin(deckVersion, eq(deckVersion.id, deck.currentVersionId))) {
  const legal = validate(getFormat(r.format), r.entries, findCard).legal;
  if (legal !== r.legal) {
    await db.update(deckVersion).set({ legal }).where(eq(deckVersion.id, r.id));
    changed++;
  }
}
console.log(`${changed} deck versions relabelled.`);
process.exit(0);
