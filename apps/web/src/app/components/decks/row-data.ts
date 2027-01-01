import { and, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { deck, deckVersion } from "@/db/schema";
import { artUrl } from "@/lib/art";
import { findCard, isLandName } from "@/lib/cards";
import { deckColors } from "@/lib/deck-colors";
import type { TierEntry } from "@/lib/deck-art";
import { listKeystone } from "@/lib/keystone";
import { loadDeckArts } from "../tournaments/deck-preview";

export interface DeckRowData {
  colors: number[];
  art: string | null;
  stars: number;
  date: string;
}

/** What a list of `DeckRow`s needs beyond the name and credit: the color shares, the keystone art and the date, for these (public) decks. */
export async function loadDeckRowData(ids: readonly string[]): Promise<Map<string, DeckRowData>> {
  const out = new Map<string, DeckRowData>();
  if (!ids.length) return out;
  const db = getDb();
  const [rows, keystone] = await Promise.all([
    db.select({ id: deck.id, stars: deck.stars, updatedAt: deck.updatedAt, entries: deckVersion.entries }).from(deck)
      .innerJoin(deckVersion, eq(deckVersion.id, deck.currentVersionId)).where(and(inArray(deck.id, [...new Set(ids)]), isNull(deck.deletedAt))),
    listKeystone(db).catch(() => [] as TierEntry[]),
  ]);
  const arts = await loadDeckArts(rows.map((r) => r.id), keystone).catch(() => new Map<string, string>());
  for (const r of rows) {
    out.set(r.id, {
      colors: deckColors(r.entries, (n) => (isLandName(n) ? [] : findCard(n)?.colors)),
      art: artUrl(arts.get(r.id), "row"),
      stars: r.stars,
      date: r.updatedAt.toLocaleDateString("en-US", { dateStyle: "medium" }),
    });
  }
  return out;
}
