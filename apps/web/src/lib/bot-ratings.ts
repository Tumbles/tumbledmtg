import { and, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "@/db";
import { botDeckRating, deck, match, matchPlayer } from "@/db/schema";
import { grow, newPlayer, playMatch, shown } from "./glicko";
import { isBotLoop } from "./play-config";
import type { Tx } from "./play";

type Conn = Db | Tx;

/**
 * TumbleBot's ratings (Brett, 2026-12-31): every deck it pilots is rated like a player of its own, with the site's Glicko-2
 * (lib/glicko.ts), from TumbleBot against TumbleBot games. An admin's repeating match (lib/bot-loop.ts) rates each game, since it
 * never ends; any other match between two TumbleBots (a tournament, say) rates its result when it ends, as a match between
 * people is. A match against a person is not touched here. Only games from now on count; a deck keeps its rating when it leaves
 * TumbleBot's choice list; both seats playing the same deck change nothing.
 */

/** Rates one result between two decks; `score` is the first deck's: 1 win, 0.5 draw, 0 loss. */
export async function rateDecks(tx: Conn, a: string, b: string, score: number, at = new Date()): Promise<void> {
  if (a === b) return;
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

/** A game of an admin's repeating match has been recorded: both decks are rated by it. */
export async function rateBotGame(tx: Tx, matchId: string, winnerSeat: number | null): Promise<void> {
  if (!isBotLoop(matchId)) return;
  const decks = await botDecks(tx, matchId);
  if (decks) await rateDecks(tx, decks[0], decks[1], winnerSeat === null ? 0.5 : winnerSeat === 1 ? 1 : 0);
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
  onList: boolean;
}

/** Every deck on TumbleBot's choice list, and any other deck that has a rating, best first. */
export async function botDeckLadder(db: Conn, format: string): Promise<BotDeckRow[]> {
  const listed = await db.select({ id: deck.id, name: deck.name }).from(deck)
    .where(and(eq(deck.botPick, true), eq(deck.visibility, "public"), eq(deck.format, format), isNull(deck.deletedAt)));
  const rated = await db.select({ r: botDeckRating, name: deck.name }).from(botDeckRating).innerJoin(deck, eq(deck.id, botDeckRating.deckId)).where(eq(deck.format, format));
  const rows = new Map<string, BotDeckRow>();
  for (const d of listed) rows.set(d.id, { deckId: d.id, name: d.name, rating: shown(newPlayer()), wins: 0, losses: 0, draws: 0, onList: true });
  for (const { r, name } of rated) {
    rows.set(r.deckId, { deckId: r.deckId, name, rating: shown({ rating: r.rating, rd: r.rd, volatility: r.volatility }), wins: r.wins, losses: r.losses, draws: r.draws, onList: rows.has(r.deckId) });
  }
  return [...rows.values()].sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));
}
