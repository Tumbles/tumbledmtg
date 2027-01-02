import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "@/db";
import { botDeckRating, deck, match, matchGame, matchPlayer } from "@/db/schema";
import { seriesOf } from "./bot-series";
import { grow, newPlayer, playMatch, shown } from "./glicko";
import { isBotLoop } from "./play-config";
import type { Tx } from "./play";

type Conn = Db | Tx;

/**
 * TumbleBot's ratings (Brett, 2026-12-31): every deck it pilots is rated like a player of its own, with the site's Glicko-2
 * (lib/glicko.ts), from TumbleBot against TumbleBot games. An admin's repeating match (lib/bot-loop.ts) rates each game, since it
 * never ends; any other match between two TumbleBots (a tournament, say) rates its result when it ends, as a match between
 * people is. A match against a person is not touched here. Only games from now on count. Only decks on TumbleBot's choice list
 * have a rating (Brett): a game with a deck off the list changes no deck's rating. A deck taken off the list has its rating
 * hidden and frozen until it is put back. Both seats playing the same deck
 * change nothing.
 */

/** A deck on TumbleBot's choice list, as the ratings count it. */
const onList = and(eq(deck.botPick, true), eq(deck.visibility, "public"), isNull(deck.deletedAt));

/** Rates one result between two decks; `score` is the first deck's: 1 win, 0.5 draw, 0 loss. */
export async function rateDecks(tx: Conn, a: string, b: string, score: number, at = new Date()): Promise<void> {
  if (a === b) return;
  const listed = new Set((await tx.select({ id: deck.id }).from(deck).where(and(onList, inArray(deck.id, [a, b])))).map((d) => d.id));
  if (listed.size < 2) return;
  const rows = await tx.select().from(botDeckRating).where(inArray(botDeckRating.deckId, [a, b]));
  const state = (id: string) => {
    const r = rows.find((x) => x.deckId === id);
    return r
      ? { p: { rating: r.rating, rd: r.rd, volatility: r.volatility }, last: r.lastRatedAt.getTime(), wins: r.wins, losses: r.losses, draws: r.draws }
      : { p: newPlayer(), last: at.getTime(), wins: 0, losses: 0, draws: 0 };
  };
  const sa = state(a);
  const sb = state(b);
  const [na, nb] = playMatch(grow(sa.p, at.getTime() - sa.last), grow(sb.p, at.getTime() - sb.last), score);
  const save = async (id: string, s: ReturnType<typeof state>, p: typeof na, own: number) => {
    const v = { rating: p.rating, rd: p.rd, volatility: p.volatility, lastRatedAt: at, wins: s.wins + (own === 1 ? 1 : 0), losses: s.losses + (own === 0 ? 1 : 0), draws: s.draws + (own === 0.5 ? 1 : 0) };
    await tx.insert(botDeckRating).values({ deckId: id, ...v }).onConflictDoUpdate({ target: botDeckRating.deckId, set: v });
  };
  await save(a, sa, na, score);
  await save(b, sb, nb, 1 - score);
}

/** The two decks of a match between two TumbleBots, by seat, or null when a seat has a person or no deck is linked. */
async function botDecks(tx: Conn, matchId: string): Promise<[string, string] | null> {
  const seats = await tx.select({ seat: matchPlayer.seat, userId: matchPlayer.userId, deckId: matchPlayer.deckId }).from(matchPlayer).where(eq(matchPlayer.matchId, matchId));
  const one = seats.find((s) => s.seat === 1);
  const two = seats.find((s) => s.seat === 2);
  if (!one?.deckId || !two?.deckId || one.userId || two.userId) return null;
  return [one.deckId, two.deckId];
}

/**
 * A game of an admin's repeating match has been recorded. Run as single games, each game rates both decks. Run as best-of-three,
 * only the game that decides a match does, by the match's winner (Brett, 2026-12-31: never a rating after one game of a best of
 * three); a match cut off before it is decided rates nothing.
 */
export async function rateBotGame(tx: Tx, matchId: string, winnerSeat: number | null): Promise<void> {
  if (!isBotLoop(matchId)) return;
  const [m] = await tx.select({ bestOf: match.bestOf }).from(match).where(eq(match.id, matchId));
  let score = winnerSeat === null ? 0.5 : winnerSeat === 1 ? 1 : 0;
  if (m && m.bestOf > 1) {
    const games = await tx.select({ winner: matchGame.winnerSeat }).from(matchGame).where(eq(matchGame.matchId, matchId)).orderBy(asc(matchGame.gameNo));
    const decided = seriesOf(games.map((g) => g.winner), m.bestOf).decided.at(-1);
    if (!decided) return;
    score = decided === 1 ? 1 : 0;
  }
  const decks = await botDecks(tx, matchId);
  if (decks) await rateDecks(tx, decks[0], decks[1], score);
}

/** A match ended: when it was between two TumbleBots (and not a repeating match, whose games were rated one by one), its result rates both decks. */
export async function rateBotMatch(tx: Tx, matchId: string, winnerSeat: number | null): Promise<void> {
  if (isBotLoop(matchId) || winnerSeat === null) return;
  const [m] = await tx.select({ source: match.source }).from(match).where(eq(match.id, matchId));
  if (m?.source !== "tournament" && m?.source !== "ai") return;
  const decks = await botDecks(tx, matchId);
  if (decks) await rateDecks(tx, decks[0], decks[1], winnerSeat === 1 ? 1 : 0);
}

export interface BotDeckRow {
  deckId: string;
  name: string;
  /** Shown as a player's rating is (rating minus twice the uncertainty); a deck with no game is 800, as a new player. */
  rating: number;
  wins: number;
  losses: number;
  draws: number;
}

/** Every deck on TumbleBot's choice list, best first. */
export async function botDeckLadder(db: Conn, format: string): Promise<BotDeckRow[]> {
  const listed = await db.select({ id: deck.id, name: deck.name, r: botDeckRating }).from(deck)
    .leftJoin(botDeckRating, eq(botDeckRating.deckId, deck.id)).where(and(onList, eq(deck.format, format)));
  return listed
    .map(({ id, name, r }) => ({
      deckId: id, name, rating: shown(r ? { rating: r.rating, rd: r.rd, volatility: r.volatility } : newPlayer()),
      wins: r?.wins ?? 0, losses: r?.losses ?? 0, draws: r?.draws ?? 0,
    }))
    .sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));
}

/** The index a roll in [0, 1) lands on when each weight is that item's share of their sum (a weight below 0 counts as 0). */
export function pickWeightedIndex(weights: readonly number[], roll: number): number {
  const w = weights.map((x) => Math.max(0, x));
  const total = w.reduce((a, b) => a + b, 0);
  if (!total) return Math.min(Math.floor(roll * w.length), w.length - 1);
  let left = roll * total;
  for (const [i, x] of w.entries()) { if (left < x) return i; left -= x; }
  return w.length - 1;
}

/** The ladder rating of each deck, as the ladder shows it; a deck with no game is 800 (`newPlayer`). */
export async function botDeckRatings(db: Conn, ids: readonly string[]): Promise<Map<string, number>> {
  const rows = ids.length ? await db.select().from(botDeckRating).where(inArray(botDeckRating.deckId, [...ids])) : [];
  return new Map(ids.map((id) => {
    const r = rows.find((x) => x.deckId === id);
    return [id, shown(r ? { rating: r.rating, rd: r.rd, volatility: r.volatility } : newPlayer())];
  }));
}

/** A deck's weight in the pick: 10^(rating/400), so the odds between two decks are the standard Elo win odds (1600 against 1200 is about 91 to 9). Scaled by the best rating so it cannot overflow. */
export function eloWeights(ratings: readonly number[]): number[] {
  const top = Math.max(...ratings);
  return ratings.map((r) => 10 ** ((r - top) / 400));
}

/** Brett, 2027-01-02: TumbleBot picks from its choice list, higher-rated decks favored by Elo odds (weight 10^(rating/400)). `n` decks come back (repeats possible). */
export async function pickBotDecks<T extends { id: string }>(db: Conn, decks: readonly T[], n = 1, rand: () => number = Math.random): Promise<T[]> {
  if (!decks.length) return [];
  const rating = await botDeckRatings(db, decks.map((d) => d.id));
  const weights = eloWeights(decks.map((d) => rating.get(d.id)!));
  return Array.from({ length: n }, () => decks[pickWeightedIndex(weights, rand())]!);
}
