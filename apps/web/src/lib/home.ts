import { and, asc, desc, eq, gt, gte, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { deck, deckVersion, leagueRun, legacyUser, tournament, tournamentPlayer, user } from "@/db/schema";
import { monthLabel } from "./leagues";

/** What the home page lists besides the Deck of the Day: recent winners, the lists published by hand and the next tournament. */

export interface Winner {
  deckId: string;
  name: string;
  stars: number;
  /** Whoever played the deck. */
  pilot: string;
  /** "Won TBLD Friday", "5-0 in the January league". */
  result: string;
  at: Date;
}

/** "TumbledMTG Weekly 2022-04-08" reads as "Weekly": the home page shows no dates. */
export const tournamentLabel = (name: string) => name.replace(/^TumbledMTG\s+/, "").replace(/\s+\d{4}-\d{2}-\d{2}$/, "");

/** "Won TBLD Friday"; an old weekly has no name left without its date. */
export function wonLabel(name: string): string {
  const label = tournamentLabel(name);
  return label === "Weekly" ? "Won a weekly tournament" : `Won ${label}`;
}

/** "2nd in a weekly tournament", "3rd in Switchup": a place below the win. */
export function placedLabel(name: string, place: number): string {
  const ord = place % 100 >= 11 && place % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[place % 10] ?? "th";
  const label = tournamentLabel(name);
  return `${place}${ord} in ${label === "Weekly" ? "a weekly tournament" : label}`;
}

/** "5-0 in the January league"; a league of an earlier year says which. */
export function runLabel(wins: number, losses: number, month: string, now = new Date()): string {
  const [name, year] = monthLabel(month).split(" ");
  return `${wins}-${losses} in the ${name}${year === String(now.getUTCFullYear()) ? "" : ` ${year}`} league`;
}

/** The newest `n` results, one per deck, newest first; every deck with a star stays whatever its age. */
export function newestWinners(all: readonly Winner[], n: number): Winner[] {
  const seen = new Set<string>();
  let kept = 0;
  return [...all].sort((a, b) => b.at.getTime() - a.at.getTime()).filter((w) => !seen.has(w.deckId) && Boolean(seen.add(w.deckId))).filter((w) => (w.result && kept++ < n) || w.stars > 0);
}

const pilot = { pilot: user.displayUsername, username: user.username, userName: user.name, legacyName: legacyUser.username };
const pilotName = (r: { pilot: string | null; username: string | null; userName: string | null; legacyName: string | null }) => r.pilot ?? r.username ?? r.userName ?? r.legacyName ?? "?";
const visible = and(eq(deck.visibility, "public"), isNull(deck.deletedAt));

/** Decks that won a tournament or finished a league run with 4 or 5 wins, newest first. A winner with no public deck (TumbleBot) isn't listed. */
export async function recentWinners(db: Db, n = 10, now = new Date()): Promise<Winner[]> {
  const won = await db.select({ ...pilot, deckId: deck.id, name: deck.name, stars: deck.stars, event: tournament.name, kind: tournament.kind, startsAt: tournament.startsAt, finishedAt: tournament.finishedAt })
    .from(tournamentPlayer)
    .innerJoin(tournament, eq(tournament.id, tournamentPlayer.tournamentId))
    .innerJoin(deck, eq(deck.id, tournamentPlayer.deckId))
    .leftJoin(user, eq(user.id, deck.ownerId))
    .leftJoin(legacyUser, eq(legacyUser.id, deck.legacyOwnerId))
    .where(and(eq(tournament.status, "finished"), eq(tournamentPlayer.placeLow, 1), eq(tournamentPlayer.placeHigh, 1), eq(tournamentPlayer.bot, false), visible));
  const runs = await db.select({ ...pilot, deckId: deck.id, name: deck.name, stars: deck.stars, wins: leagueRun.wins, losses: leagueRun.losses, month: leagueRun.month, endedAt: leagueRun.endedAt })
    .from(leagueRun)
    .innerJoin(deckVersion, eq(deckVersion.id, leagueRun.deckVersionId))
    .innerJoin(deck, eq(deck.id, deckVersion.deckId))
    .leftJoin(user, eq(user.id, deck.ownerId))
    .leftJoin(legacyUser, eq(legacyUser.id, deck.legacyOwnerId))
    .where(and(eq(leagueRun.status, "ended"), gte(leagueRun.wins, 4), visible));
  // Every public deck with a star; one with no event result shows none and is dated by its publishing
  const starred = await db.select({ ...pilot, deckId: deck.id, name: deck.name, stars: deck.stars, publishedAt: deck.publishedAt, createdAt: deck.createdAt })
    .from(deck)
    .leftJoin(user, eq(user.id, deck.ownerId))
    .leftJoin(legacyUser, eq(legacyUser.id, deck.legacyOwnerId))
    .where(and(visible, gt(deck.stars, 0)));
  // A starred deck that did not win still came from an event: its best place
  const placedRows = await db.select({ deckId: deck.id, event: tournament.name, kind: tournament.kind, startsAt: tournament.startsAt, finishedAt: tournament.finishedAt, place: sql<number>`coalesce(${tournamentPlayer.placeLow}, 99)` })
    .from(tournamentPlayer)
    .innerJoin(tournament, eq(tournament.id, tournamentPlayer.tournamentId))
    .innerJoin(deck, eq(deck.id, tournamentPlayer.deckId))
    .where(and(eq(tournament.status, "finished"), gt(tournamentPlayer.placeLow, 1), eq(tournamentPlayer.bot, false), gt(deck.stars, 0), visible));
  const placed = new Map<string, (typeof placedRows)[number]>();
  for (const r of placedRows) { const b = placed.get(r.deckId); if (!b || r.place < b.place) placed.set(r.deckId, r); }
  const withResult = new Set([...won, ...runs].map((r) => r.deckId));
  return newestWinners([
    // An imported tournament was only marked finished when it was imported or tidied, so its start is its date
    ...won.map((r) => ({ deckId: r.deckId, name: r.name, stars: r.stars, pilot: pilotName(r), result: wonLabel(r.event), at: (r.kind === "legacy" ? null : r.finishedAt) ?? r.startsAt })),
    ...runs.flatMap((r) => (r.endedAt ? [{ deckId: r.deckId, name: r.name, stars: r.stars, pilot: pilotName(r), result: runLabel(r.wins, r.losses, r.month, now), at: r.endedAt }] : [])),
    ...starred.filter((r) => !withResult.has(r.deckId)).map((r) => ({ deckId: r.deckId, name: r.name, stars: r.stars, pilot: pilotName(r), result: "", at: r.publishedAt ?? r.createdAt }))
      .map((w) => { const p = placed.get(w.deckId); return p ? { ...w, result: placedLabel(p.event, p.place), at: (p.kind === "legacy" ? null : p.finishedAt) ?? p.startsAt } : w; }),
  ], n);
}

/** The note the old Discord bot put on the lists it made for events. */
const BOT_NOTE = "This decklist was automatically generated by the discord bot.";

/** Published by a person: not by a tournament or a league, here or by the old site's bot. */
export const isHandPublished = (d: { eventKey: string | null; description: string }) => !d.eventKey && d.description !== BOT_NOTE;

export interface PublishedDeck { deckId: string; name: string; stars: number; author: string }

/** The newest public lists someone published by hand. */
export async function handPublished(db: Db, n = 8): Promise<PublishedDeck[]> {
  const rows = await db.select({ ...pilot, deckId: deck.id, name: deck.name, stars: deck.stars, eventKey: deck.eventKey, description: deck.description, publishedAt: deck.publishedAt, createdAt: deck.createdAt })
    .from(deck)
    .leftJoin(user, eq(user.id, deck.ownerId))
    .leftJoin(legacyUser, eq(legacyUser.id, deck.legacyOwnerId))
    .where(and(visible, isNull(deck.eventKey)))
    .orderBy(desc(deck.publishedAt), desc(deck.createdAt));
  const when = (r: (typeof rows)[number]) => (r.publishedAt ?? r.createdAt).getTime();
  return rows.filter(isHandPublished).sort((a, b) => when(b) - when(a)).slice(0, n).map((r) => ({ deckId: r.deckId, name: r.name, stars: r.stars, author: pilotName(r) }));
}

/** The tournament to sign up for next: the soonest one still to start, or one waiting for players. */
export async function nextTournament(db: Db, now = new Date()): Promise<{ id: string; name: string; startsAt: Date } | null> {
  const [t] = await db.select({ id: tournament.id, name: tournament.name, startsAt: tournament.startsAt }).from(tournament)
    .where(or(eq(tournament.status, "waiting"), and(eq(tournament.status, "upcoming"), gt(tournament.startsAt, now))))
    .orderBy(asc(tournament.startsAt)).limit(1);
  return t ?? null;
}
