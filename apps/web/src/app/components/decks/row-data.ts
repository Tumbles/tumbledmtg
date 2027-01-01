import { and, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { deck, deckVersion, leagueRun, tournament, tournamentPlayer } from "@/db/schema";
import { artUrl } from "@/lib/art";
import { findCard, isLandName } from "@/lib/cards";
import { deckColors } from "@/lib/deck-colors";
import type { TierEntry } from "@/lib/deck-art";
import { listKeystone } from "@/lib/keystone";
import { loadDeckArts } from "../tournaments/deck-preview";

export type DeckOrigin = "Tournament" | "League";

export interface DeckRowData {
  origin: DeckOrigin | null;
  colors: number[];
  art: string | null;
  stars: number;
  date: string;
}

/**
 * Which of these decks an event published (the recorded event link, never the deck's name): the entry of a tournament
 * player or a league run that points at the deck, with the deck published when or after the event began. A list its author
 * published by hand before entering it is the author's own and gets no label.
 */
export async function loadDeckOrigins(ids: readonly string[]): Promise<Map<string, DeckOrigin>> {
  const out = new Map<string, DeckOrigin>();
  const list = [...new Set(ids)];
  if (!list.length) return out;
  const db = getDb();
  const [decks, trn, lg] = await Promise.all([
    db.select({ id: deck.id, eventKey: deck.eventKey, publishedAt: deck.publishedAt, createdAt: deck.createdAt }).from(deck).where(inArray(deck.id, list)),
    db.select({ deckId: tournamentPlayer.deckId, startsAt: tournament.startsAt }).from(tournamentPlayer).innerJoin(tournament, eq(tournament.id, tournamentPlayer.tournamentId)).where(inArray(tournamentPlayer.deckId, list)),
    db.select({ deckId: leagueRun.deckId, startedAt: leagueRun.startedAt }).from(leagueRun).where(inArray(leagueRun.deckId, list)),
  ]);
  for (const d of decks) {
    const kind = d.eventKey?.split(":")[0];
    if (kind === "tournament") out.set(d.id, "Tournament");
    else if (kind === "league") out.set(d.id, "League");
  }
  const at = new Map(decks.map((d) => [d.id, (d.publishedAt ?? d.createdAt).getTime()]));
  for (const t of trn) if (t.deckId && !out.has(t.deckId) && (at.get(t.deckId) ?? 0) >= t.startsAt.getTime()) out.set(t.deckId, "Tournament");
  for (const r of lg) if (r.deckId && !out.has(r.deckId) && (at.get(r.deckId) ?? 0) >= r.startedAt.getTime()) out.set(r.deckId, "League");
  return out;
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
  const origins = await loadDeckOrigins(rows.map((r) => r.id)).catch(() => new Map<string, DeckOrigin>());
  for (const r of rows) {
    out.set(r.id, {
      origin: origins.get(r.id) ?? null,
      colors: deckColors(r.entries, (n) => (isLandName(n) ? [] : findCard(n)?.colors)),
      art: artUrl(arts.get(r.id), "row"),
      stars: r.stars,
      date: r.updatedAt.toLocaleDateString("en-US", { dateStyle: "medium" }),
    });
  }
  return out;
}
