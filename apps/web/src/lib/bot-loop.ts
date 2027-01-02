import { and, asc, desc, eq, inArray, like, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { deck, match, matchGame, matchPlayer } from "@/db/schema";
import { gameServer } from "./game-server";
import { maintenance, swapWaiting } from "./maintenance";
import { playChanged } from "./play-bus";
import { seriesOf, type Series } from "./bot-series";
import { BOT_LOOP_PREFIX, isBotLoop, PLAY_FORMATS } from "./play-config";
import { pickBotDecks } from "./bot-ratings";
import { AI_NAME, assertNotPaused, botChoiceDecks, newMatchId, PlayError, sendMatch, usableDeck } from "./play";
import { isAdmin } from "./tournaments";

/**
 * An admin's repeating TumbleBot against TumbleBot (Brett, 2026-12-31), to watch how TumbleBot plays a deck. It is one match on the
 * game server (flagged `endless`) whose games follow one another, so a spectator is never moved to another match. Every game is
 * recorded like any other TumbleBot game, so it counts in the player one / player two statistics. The match ends when an admin stops
 * it, or after the game that ends while a game server update is waiting (deploy/swap-game.sh), so the loop never holds an update up.
 * Its match IDs start with {@link BOT_LOOP_PREFIX}.
 */

const ACTIVE = ["starting", "playing"];

export interface BotLoopView {
  id: string;
  decks: { seat: number; id: string; name: string }[];
  games: number;
  wins: [number, number];
  startedAt: Date;
  /** 1: single games; 3: matches of best of three. */
  bestOf: number;
  /** Best of three: the matches decided and the one in progress. */
  series: Pick<Series, "open" | "done"> | null;
}

/** The loop that is running, or null. */
export async function currentBotLoop(db: Db): Promise<BotLoopView | null> {
  const [m] = await db.select().from(match).where(and(like(match.id, `${BOT_LOOP_PREFIX}%`), inArray(match.status, ACTIVE))).orderBy(desc(match.createdAt)).limit(1);
  if (!m) return null;
  const seats = await db.select({ seat: matchPlayer.seat, deckId: matchPlayer.deckId, name: deck.name, won: matchPlayer.gamesWon })
    .from(matchPlayer).leftJoin(deck, eq(deck.id, matchPlayer.deckId)).where(eq(matchPlayer.matchId, m.id));
  const played = await db.select({ winner: matchGame.winnerSeat }).from(matchGame).where(eq(matchGame.matchId, m.id)).orderBy(asc(matchGame.gameNo));
  const of = (seat: number) => seats.find((s) => s.seat === seat);
  const series = m.bestOf > 1 ? seriesOf(played.map((g) => g.winner), m.bestOf) : null;
  return {
    id: m.id,
    decks: seats.map((s) => ({ seat: s.seat, id: s.deckId ?? "", name: s.name ?? "?" })).sort((a, b) => a.seat - b.seat),
    games: played.length,
    wins: [of(1)?.won ?? 0, of(2)?.won ?? 0],
    startedAt: m.createdAt,
    bestOf: m.bestOf,
    series: series && { open: series.open, done: series.done },
  };
}

/** Why the latest loop ended, when it ended for a game server update (so the admin knows to start it again), or null. */
export async function lastBotLoopEnd(db: Db): Promise<{ at: Date; forUpdate: boolean } | null> {
  const [m] = await db.select({ at: match.finishedAt, reason: match.endReason, status: match.status }).from(match)
    .where(like(match.id, `${BOT_LOOP_PREFIX}%`)).orderBy(desc(match.createdAt)).limit(1);
  if (!m || ACTIVE.includes(m.status) || !m.at) return null;
  return { at: m.at, forUpdate: m.reason === "update" };
}

/** A deck id from an id or a link to the deck page. */
const deckIdOf = (ref: string) => ref.trim().replace(/[?#].*$/, "").replace(/\/+$/, "").split("/").pop() ?? "";

/** An admin starts the loop. A side's deck is a deck id or link, or empty for a random deck from TumbleBot's choice list. */
export async function startBotLoop(db: Db, adminId: string, refs: [string, string], bestOf = 3): Promise<string> {
  if (bestOf !== 1 && bestOf !== 3) throw new PlayError("Single games or best of three.");
  if (!(await isAdmin(db, adminId))) throw new PlayError("Only admins can do that.", 403);
  assertNotPaused();
  if (swapWaiting()) throw new PlayError("A game server update is waiting for the games to end. Start it again after the update.", 503);
  if (await currentBotLoop(db)) throw new PlayError("TumbleBot is already playing itself. Stop that first.", 409);
  const format = PLAY_FORMATS[0];
  const choices = await botChoiceDecks(db, format);
  const seats: Awaited<ReturnType<typeof usableDeck>>[] = [];
  for (const ref of refs) {
    let id = deckIdOf(ref);
    if (!id) {
      const [pick] = await pickBotDecks(db, choices);
      if (!pick) throw new PlayError("TumbleBot has no decks to choose from yet.");
      id = pick.id;
    }
    seats.push(await usableDeck(db, adminId, id, format, true));
  }
  const id = `${BOT_LOOP_PREFIX}${newMatchId()}`;
  await db.transaction(async (tx) => {
    await tx.insert(match).values({ id, format, bestOf, clock: "none", source: "ai", rated: false, status: "starting" });
    await tx.insert(matchPlayer).values(seats.map((d, i) => ({ matchId: id, seat: i + 1, userId: null, name: i ? `${AI_NAME} 2` : AI_NAME, deckId: d.deckId, deckVersionId: d.versionId })));
  });
  await sendMatch(db, id);
  const [m] = await db.select({ status: match.status }).from(match).where(eq(match.id, id));
  if (m?.status === "aborted") throw new PlayError("The game server couldn't start it.", 502);
  return id;
}

/** An admin stops the loop. The game being played is dropped; the games before it stay in the statistics. */
export async function stopBotLoop(db: Db, adminId: string): Promise<void> {
  if (!(await isAdmin(db, adminId))) throw new PlayError("Only admins can do that.", 403);
  const running = await currentBotLoop(db);
  if (!running) return;
  await endBotLoop(db, running.id, "stopped");
}

/** Ends a loop's match on the game server and here. The games it played stay; its decks are unlinked so it counts as no use of a public deck. */
export async function endBotLoop(db: Db, matchId: string, reason: "stopped" | "update"): Promise<void> {
  await gameServer().deleteMatch(matchId).catch((e) => console.error("delete bot loop match", matchId, e));
  const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(matchGame).where(eq(matchGame.matchId, matchId))) as [{ n: number }];
  await db.update(match).set({ status: n ? "finished" : "aborted", endReason: reason, finishedAt: new Date() }).where(and(eq(match.id, matchId), inArray(match.status, ACTIVE)));
  await unlinkLoopDecks(db, matchId);
  playChanged();
}

/** A loop match no longer links the decks it played; the statistics keep their own copy of each game's decks. */
export async function unlinkLoopDecks(db: Db, matchId: string): Promise<void> {
  if (isBotLoop(matchId)) await db.update(matchPlayer).set({ deckId: null, deckVersionId: null }).where(eq(matchPlayer.matchId, matchId));
}

/** After a game of a loop: ends it, a moment later, when a game server update is waiting for the games to end or new games are paused. */
export function endLoopForUpdate(db: Db, matchId: string): void {
  if (!isBotLoop(matchId) || !(swapWaiting() || maintenance())) return;
  // The game server is still posting this event: let it finish before the match is deleted
  setTimeout(() => void endBotLoop(db, matchId, "update").catch((e) => console.error("end bot loop", matchId, e)), 2000);
}
