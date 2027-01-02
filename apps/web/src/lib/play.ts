import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNull, like, lt, ne, or, sql } from "drizzle-orm";
import { artLabel, FORMATS, getFormat, validate, type StoredEntry } from "@tbld/rules";
import type { Db } from "@/db";
import { deck, deckVersion, leagueRun, match, matchGame, matchPlayer, openGame, queueEntry, tournament, user, userAvatar } from "@/db/schema";
import { avatarPath } from "./avatars";
import { addBugReport } from "./bug-reports";
import { BOT_AVATAR } from "./bot";
import { findCard } from "./cards";
import { listPublicDecksRanked } from "./decks";
import { eventsUrl, gameServer, gameServerMatchCount, siteUrl, type GameDeckCard } from "./game-server";
import { isGuestEmail } from "./guest";
import { afterLeagueMatch, joinLeagueQueue, myRun, type MyRun } from "./leagues";
import { maintenance } from "./maintenance";
import { isAway, onlineIds, playChanged } from "./play-bus";
import { pickBotDecks } from "./bot-ratings";
import { AWAY_MS, BOT_LOOP_PREFIX, CLOCK_CHOICES, clockById, DISCONNECT_SECONDS, isBotLoop, MATCH_STALE_MS, PLAY_FORMATS, queueById, QUEUES, SIDEBOARD_SECONDS, spectatable } from "./play-config";
import { READY_SECONDS } from "./tournament-config";
import { rateBotGame, rateBotMatch } from "./bot-ratings";
import { playerRatings, rateMatch, type PlayerRating } from "./ratings";
import { recordGameStat, type GameFacts } from "./stats";
import { tournamentStrip, type TournamentStrip } from "./tournaments";

export class PlayError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Conn = Db | Tx;

const newId = () => randomBytes(9).toString("base64url");
export const newMatchId = newId;
export const displayName = sql<string>`coalesce(${user.displayUsername}, ${user.username}, ${user.name})`;
const ACTIVE = ["starting", "playing"];

function hashPassword(pw: string): string {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(pw, salt, 32).toString("hex")}`;
}
function checkPassword(pw: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  const got = scryptSync(pw, salt!, 32);
  return timingSafeEqual(got, Buffer.from(hash!, "hex"));
}

// ── Decks ────────────────────────────────────────────────────────────────

export interface UsableDeck {
  deckId: string;
  versionId: number;
  entries: StoredEntry[];
}

/** The user's deck (or, with `allowPublic`, anyone's public deck), if its current version can be played online in `format`. */
export async function usableDeck(db: Conn, userId: string, deckId: string, format: string, allowPublic = false): Promise<UsableDeck> {
  const [row] = await db
    .select({ d: deck, v: deckVersion })
    .from(deck)
    .innerJoin(deckVersion, eq(deckVersion.id, deck.currentVersionId))
    .where(and(eq(deck.id, deckId), allowPublic ? or(eq(deck.ownerId, userId), eq(deck.visibility, "public")) : eq(deck.ownerId, userId), isNull(deck.deletedAt)));
  if (!row) throw new PlayError(allowPublic ? "Choose one of your decks or a public deck." : "Choose one of your saved decks.");
  if (row.d.format !== format) throw new PlayError(`That deck isn't a ${getFormat(format).name} deck.`);
  const v = validate(getFormat(format), row.v.entries, findCard);
  if (!v.legal) throw new PlayError("That deck isn't legal: " + v.problems.filter((p) => p.kind === "rule").map((p) => p.text).join(" "));
  if (!v.playableOnline) throw new PlayError(v.problems.find((p) => p.kind === "online")?.text ?? "That deck can't be played online yet.");
  return { deckId, versionId: row.v.id, entries: row.v.entries };
}

/** The deck as the game server takes it: main deck and sideboard, basic lands by art number. */
export function gameDeck(format: string, entries: readonly StoredEntry[]): { main: GameDeckCard[]; sideboard: GameDeckCard[] } {
  const sections = getFormat(format).sections.filter((s) => !s.outside).map((s) => s.id);
  const out = { main: [] as GameDeckCard[], sideboard: [] as GameDeckCard[] };
  for (const e of entries) {
    if (!sections.includes(e.section)) continue;
    const list = e.section === "side" ? out.sideboard : out.main;
    const versions = findCard(e.name)?.basicVersions;
    const i = e.art && versions ? versions.findIndex((v) => v.picture === e.art) : -1;
    const art = i >= 0 ? Number(artLabel(versions![i]!.pictureFile, i)) : undefined;
    const name = e.name.replace(/_/g, " // "); // the engine names a split card "Fire // Ice"; the pool says "Fire_Ice"
    const same = list.find((c) => c.name === name && c.art === art);
    if (same) same.count += e.count;
    else list.push(art === undefined ? { name, count: e.count } : { name, count: e.count, art });
  }
  return out;
}

// ── Matches ──────────────────────────────────────────────────────────────

/** The user's unfinished match, if any; a tournament match first. */
export async function activeMatchId(db: Conn, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: match.id })
    .from(matchPlayer)
    .innerJoin(match, eq(match.id, matchPlayer.matchId))
    .where(and(eq(matchPlayer.userId, userId), inArray(match.status, ACTIVE), gt(match.createdAt, new Date(Date.now() - MATCH_STALE_MS))))
    .orderBy(desc(sql`${match.tournamentId} is not null`), desc(match.createdAt))
    .limit(1);
  return row?.id ?? null;
}

/** New games can't start while a card update is being put live. */
export function assertNotPaused() {
  const m = maintenance();
  if (m) throw new PlayError(m, 503);
}

export async function assertFree(db: Conn, userId: string) {
  assertNotPaused();
  if (await activeMatchId(db, userId)) throw new PlayError("Finish your current match first.", 409);
}

export interface Seat {
  /** Null for a TumbleBot entrant of a tournament, which has no account. */
  userId: string | null;
  /** A TumbleBot's name in the match. */
  botName?: string;
  deck: UsableDeck;
  /** League matches: the run played. */
  runId?: string;
  /** Games the player has before game 1 (a Grand Final's head start). */
  wins?: number;
}

export interface MatchSpec {
  format: string;
  bestOf: number;
  clock: string;
  source: string;
  rated?: boolean;
  queue?: string;
  tournament?: { id: string; round: number; table: number };
}

/** Records a match and clears both players' other open games and queue entries. Call `sendMatch` after the transaction. */
export async function recordMatch(tx: Tx, spec: MatchSpec, seats: Seat[]): Promise<string> {
  assertNotPaused();
  const id = newId();
  const ids = seats.flatMap((s) => (s.userId ? [s.userId] : []));
  const names = new Map((await tx.select({ id: user.id, name: displayName }).from(user).where(inArray(user.id, ids))).map((r) => [r.id, r.name]));
  await tx.insert(match).values({
    id, format: spec.format, bestOf: spec.bestOf, clock: spec.clock, source: spec.source, queue: spec.queue ?? null, rated: spec.rated ?? false, status: "starting",
    tournamentId: spec.tournament?.id ?? null, roundNo: spec.tournament?.round ?? null, tableNo: spec.tournament?.table ?? null,
  });
  await tx.insert(matchPlayer).values(seats.map((s, i) => ({ matchId: id, seat: i + 1, userId: s.userId, name: s.botName ?? names.get(s.userId ?? "") ?? "?", deckId: s.deck.deckId, deckVersionId: s.deck.versionId, leagueRunId: s.runId ?? null, gamesWon: s.wins ?? 0 })));
  await tx.update(openGame).set({ status: "cancelled" }).where(and(eq(openGame.status, "open"), inArray(openGame.hostId, ids)));
  await tx.delete(queueEntry).where(inArray(queueEntry.userId, ids));
  return id;
}

/** The avatar the game client shows for a player: absolute, since the client is on play.<domain>; none means initials. */
function gameAvatar(p: { username: string | null; image: string | null; uploaded: Date | null }): string | undefined {
  if (!p.username || (!p.uploaded && !p.image)) return undefined;
  // The client shows it at 34px (68 for high-DPI screens)
  return `${siteUrl()}${avatarPath(p.username)}?s=68${p.uploaded ? `&v=${p.uploaded.getTime()}` : ""}`;
}

/** Sends a recorded match to the game server. If that fails the match is aborted. */
export async function sendMatch(db: Db, id: string): Promise<void> {
  const [m] = await db.select().from(match).where(eq(match.id, id));
  if (!m) return;
  const players = await db
    .select({ seat: matchPlayer.seat, userId: matchPlayer.userId, name: matchPlayer.name, gamesWon: matchPlayer.gamesWon, entries: deckVersion.entries, username: user.username, image: user.image, uploaded: userAvatar.updatedAt, email: user.email, deckId: matchPlayer.deckId })
    .from(matchPlayer)
    .innerJoin(deckVersion, eq(deckVersion.id, matchPlayer.deckVersionId))
    .leftJoin(user, eq(user.id, matchPlayer.userId))
    .leftJoin(userAvatar, eq(userAvatar.userId, matchPlayer.userId))
    .where(eq(matchPlayer.matchId, id))
    .orderBy(asc(matchPlayer.seat));
  const seconds = clockById(m.clock)?.seconds ?? null;
  const guest = players.find((p) => isGuestEmail(p.email));
  try {
    await gameServer().createMatch({
      guest: guest?.deckId ? { seat: guest.seat, deckId: guest.deckId } : undefined,
      matchId: id, format: m.format, bestOf: m.bestOf, wins: players.some((p) => p.gamesWon) ? players.map((p) => p.gamesWon) : undefined, clock: seconds === null ? null : { seconds }, disconnectSeconds: DISCONNECT_SECONDS,
      spectators: spectatable(m.source),
      endless: isBotLoop(id) || undefined,
      competitive: m.source === "league" || m.source === "tournament" || (m.source === "queue" && m.rated),
      readySeconds: m.source === "tournament" ? READY_SECONDS : null, sideboardSeconds: m.bestOf > 1 ? SIDEBOARD_SECONDS : null,
      players: players.map((p) => (m.source === "ai" || m.source === "tournament") && p.userId === null
        // A repeating TumbleBot match of single games has no sideboard: every game is played with the deck as it is
        ? { seat: p.seat, ai: true, name: p.name, deck: isBotLoop(id) && m.bestOf === 1 ? { ...gameDeck(m.format, p.entries), sideboard: [] } : gameDeck(m.format, p.entries), avatar: `${siteUrl()}${BOT_AVATAR}` }
        : { seat: p.seat, userId: p.userId!, name: p.name, deck: gameDeck(m.format, p.entries), avatar: gameAvatar(p) }),
      eventsUrl: eventsUrl(), returnUrl: `${siteUrl()}/matches/${id}`,
      // The end-of-match popup's button back to the tournament
      tournamentUrl: m.source === "tournament" && m.tournamentId ? `${siteUrl()}/tournaments/${m.tournamentId}` : undefined,
    });
  } catch (e) {
    console.error("match not started", id, e);
    await db.update(match).set({ status: "aborted", endReason: "server_error", finishedAt: new Date() }).where(eq(match.id, id));
  }
  playChanged();
}

/** A player cancels a match nobody has started playing. */
export async function cancelMatch(db: Db, userId: string, id: string): Promise<void> {
  const [row] = await db.select({ status: match.status, source: match.source }).from(match)
    .innerJoin(matchPlayer, eq(matchPlayer.matchId, match.id)).where(and(eq(match.id, id), eq(matchPlayer.userId, userId)));
  if (!row) throw new PlayError("Not your match.", 404);
  if (row.status !== "starting" || (row.source !== "custom" && row.source !== "ai")) throw new PlayError("This match can't be cancelled now.", 409);
  await db.update(match).set({ status: "aborted", endReason: "cancelled", finishedAt: new Date() }).where(and(eq(match.id, id), eq(match.status, "starting")));
  await gameServer().deleteMatch(id).catch((e) => console.error("delete match", id, e));
  playChanged();
}

/** Ranked and league matches can't be cancelled once matched: a player concedes the whole match instead. */
export async function concedeMatch(db: Db, userId: string, id: string): Promise<void> {
  const [row] = await db.select({ status: match.status, source: match.source, seat: matchPlayer.seat }).from(match)
    .innerJoin(matchPlayer, eq(matchPlayer.matchId, match.id)).where(and(eq(match.id, id), eq(matchPlayer.userId, userId)));
  if (!row) throw new PlayError("Not your match.", 404);
  if (!ACTIVE.includes(row.status) || !["queue", "league", "ai"].includes(row.source)) throw new PlayError("This match can't be conceded now.", 409);
  const [other] = await db.select({ seat: matchPlayer.seat }).from(matchPlayer).where(and(eq(matchPlayer.matchId, id), ne(matchPlayer.seat, row.seat)));
  if (!other) throw new PlayError("This match has no opponent.", 409);
  await applyEvent(db, { type: "match_ended", matchId: id, winnerSeat: other.seat, reason: "concede" });
  const running = await gameServer().deleteMatch(id).catch((e) => console.error("delete match", id, e));
  // The game being played ends with the match; the game server posts nothing for it
  if (running) await db.transaction((tx) => recordGameStat(tx, id, { gameNo: running.game, winnerSeat: other.seat, reason: "concede", facts: running }));
}

/** The seat a user holds in an unfinished match, or null. */
export async function seatOf(db: Db, matchId: string, userId: string) {
  const [row] = await db.select({ seat: matchPlayer.seat, name: matchPlayer.name, status: match.status }).from(matchPlayer)
    .innerJoin(match, eq(match.id, matchPlayer.matchId)).where(and(eq(matchPlayer.matchId, matchId), eq(matchPlayer.userId, userId)));
  return row && ACTIVE.includes(row.status) ? row : null;
}

// ── Custom games and challenges ──────────────────────────────────────────

export interface GameInput {
  format: string;
  bestOf: number;
  clock: string;
  deckId: string;
  password?: string;
  /** Username of the player challenged. */
  invite?: string;
}

function checkSettings(format: string, bestOf: number, clock: string) {
  if (!(PLAY_FORMATS as readonly string[]).includes(format) || !(format in FORMATS)) throw new PlayError("That format can't be played online yet.");
  if (bestOf !== 1 && bestOf !== 3) throw new PlayError("Best of 1 or 3.");
  if (!CLOCK_CHOICES[bestOf]!.ids.includes(clock)) throw new PlayError("Unknown clock setting.");
}

export async function createOpenGame(db: Db, hostId: string, input: GameInput): Promise<string> {
  checkSettings(input.format, input.bestOf, input.clock);
  await assertFree(db, hostId);
  const d = await usableDeck(db, hostId, input.deckId, input.format, true);
  let invitedId: string | null = null;
  if (input.invite) {
    const [u] = await db.select({ id: user.id }).from(user).where(eq(user.username, input.invite.toLowerCase()));
    if (!u) throw new PlayError("No player with that name.", 404);
    if (u.id === hostId) throw new PlayError("You can't challenge yourself.");
    invitedId = u.id;
  }
  const id = newId();
  await db.insert(openGame).values({
    id, hostId, hostDeckId: d.deckId, hostDeckVersionId: d.versionId, format: input.format, bestOf: input.bestOf, clock: input.clock,
    passwordHash: input.password && !invitedId ? hashPassword(input.password) : null, invitedId,
  });
  playChanged();
  return id;
}

/** The host cancels their game, or the challenged player declines it. */
export async function closeOpenGame(db: Db, userId: string, id: string): Promise<void> {
  const [g] = await db.select().from(openGame).where(eq(openGame.id, id));
  if (!g || g.status !== "open" || (g.hostId !== userId && g.invitedId !== userId)) throw new PlayError("That game is no longer open.", 404);
  await db.update(openGame).set({ status: g.hostId === userId ? "cancelled" : "declined" }).where(and(eq(openGame.id, id), eq(openGame.status, "open")));
  playChanged();
}

/** Joins an open game (or accepts a challenge) and starts the match. Returns the match ID. */
export async function joinOpenGame(db: Db, userId: string, id: string, input: { deckId: string; password?: string }): Promise<string> {
  await assertFree(db, userId);
  const matchId = await db.transaction(async (tx) => {
    const [g] = await tx.select().from(openGame).where(eq(openGame.id, id)).for("update");
    if (!g || g.status !== "open") throw new PlayError("That game is no longer open.", 404);
    if (g.hostId === userId) throw new PlayError("That's your own game.");
    if (g.invitedId && g.invitedId !== userId) throw new PlayError("That challenge is for another player.", 403);
    if (g.passwordHash && !checkPassword(input.password ?? "", g.passwordHash)) throw new PlayError("Wrong password.", 403);
    if (await activeMatchId(tx, g.hostId)) throw new PlayError("The host is in another match.", 409);
    const mine = await usableDeck(tx, userId, input.deckId, g.format, true);
    const [hv] = await tx.select({ entries: deckVersion.entries }).from(deckVersion).where(eq(deckVersion.id, g.hostDeckVersionId));
    const host: Seat = { userId: g.hostId, deck: { deckId: g.hostDeckId, versionId: g.hostDeckVersionId, entries: hv!.entries } };
    const mid = await recordMatch(tx, { format: g.format, bestOf: g.bestOf, clock: g.clock, source: "custom" }, [host, { userId, deck: mine }]);
    await tx.update(openGame).set({ status: "started", matchId: mid }).where(eq(openGame.id, id));
    return mid;
  });
  await sendMatch(db, matchId);
  return matchId;
}

// ── Play vs AI ───────────────────────────────────────────────────────────

/** The AI's name in matches against it. */
export const AI_NAME = "TumbleBot";

export interface AiGameInput {
  deckId: string;
  /** The deck the AI plays: one of the player's decks or a public deck; empty for a random public deck. */
  aiDeckId?: string;
  /** Without `aiDeckId`: "bot" picks from TumbleBot's choice list, anything else a random starred public deck. */
  aiMode?: string;
  bestOf: number;
}

/** The decks on TumbleBot's choice list that can be played online. */
export async function botChoiceDecks(db: Conn, format: string): Promise<{ id: string; versionId: number }[]> {
  const rows = await db.select({ id: deck.id, v: deckVersion }).from(deck).innerJoin(deckVersion, eq(deckVersion.id, deck.currentVersionId))
    .where(and(eq(deck.botPick, true), eq(deck.visibility, "public"), eq(deck.format, format), isNull(deck.deletedAt)));
  return rows.filter((r) => { const v = validate(getFormat(format), r.v.entries, findCard); return v.legal && v.playableOnline; }).map((r) => ({ id: r.id, versionId: r.v.id }));
}

/** A random legal deck from TumbleBot's choice list. */
async function botChoiceDeck(db: Db, userId: string, format: string): Promise<UsableDeck> {
  const ok = await botChoiceDecks(db, format);
  const [pick] = await pickBotDecks(db, ok);
  if (!pick) throw new PlayError("TumbleBot has no decks to choose from yet.");
  return usableDeck(db, userId, pick.id, format, true);
}

/** A random public deck that can be played online, for the AI; only decks with 1+ stars when any exist. */
async function randomPublicDeck(db: Db, userId: string, format: string): Promise<UsableDeck> {
  const all = await listPublicDecksRanked(db, userId, [format]);
  const ok = all.filter((d) => { const v = validate(getFormat(format), d.entries, findCard); return v.legal && v.playableOnline; });
  const starred = ok.filter((d) => d.stars >= 1);
  const pool = starred.length ? starred : ok;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  if (!pick) throw new PlayError("No public deck can be played online yet. Choose a deck for the AI.");
  return usableDeck(db, userId, pick.id, format, true);
}

/**
 * Starts an unrated match against Forge's AI (seat 2, no user): it never counts for ratings or leagues,
 * has no clock, and the player can cancel or concede it. Returns the match ID.
 */
export async function startAiMatch(db: Db, userId: string, input: AiGameInput): Promise<string> {
  const format = PLAY_FORMATS[0];
  if (input.bestOf !== 1 && input.bestOf !== 3) throw new PlayError("Best of 1 or 3.");
  await assertFree(db, userId);
  const mine = await usableDeck(db, userId, input.deckId, format, true);
  const ai = input.aiDeckId ? await usableDeck(db, userId, input.aiDeckId, format, true) : input.aiMode === "bot" ? await botChoiceDeck(db, userId, format) : await randomPublicDeck(db, userId, format);
  const id = newId();
  await db.transaction(async (tx) => {
    const [me] = await tx.select({ name: displayName }).from(user).where(eq(user.id, userId));
    await tx.insert(match).values({ id, format, bestOf: input.bestOf, clock: "none", source: "ai", rated: false, status: "starting" });
    await tx.insert(matchPlayer).values([
      { matchId: id, seat: 1, userId, name: me?.name ?? "?", deckId: mine.deckId, deckVersionId: mine.versionId },
      { matchId: id, seat: 2, userId: null, name: AI_NAME, deckId: ai.deckId, deckVersionId: ai.versionId },
    ]);
    await tx.update(openGame).set({ status: "cancelled" }).where(and(eq(openGame.status, "open"), eq(openGame.hostId, userId)));
    await tx.delete(queueEntry).where(eq(queueEntry.userId, userId));
  });
  await sendMatch(db, id);
  return id;
}

/**
 * A TumbleBot game started by one button on a deck (the deck picker and deck pages): TumbleBot's usual deck choice
 * (its choice list, or a random deck when the list has nothing), best of 1. The one way a guest can start a game.
 */
export async function startTumbleBotGame(db: Db, userId: string, deckId: string): Promise<string> {
  const aiMode = (await botChoiceDecks(db, PLAY_FORMATS[0])).length ? "bot" : "random";
  return startAiMatch(db, userId, { deckId, aiMode, bestOf: 1 });
}

// ── Rematch (Brett, 2027-01-02) ──────────────────────────────────────────

export interface RematchInfo {
  matchId: string;
  /** Against TumbleBot ("bot") or a person ("human"). */
  kind: "bot" | "human";
  format: string;
  bestOf: number;
  clock: string;
  /** The player asking and the other seat. */
  mine: { seat: number; userId: string; deckId: string | null; deckVersionId: number | null };
  other: { seat: number; userId: string | null; name: string; deckId: string | null; deckVersionId: number | null };
  /** The match is still recorded as in progress: the site hasn't heard it end yet. */
  active: boolean;
}

/** The match a player may rematch: not ranked, league or tournament, not a visitor's, and one they played. */
export async function rematchInfo(db: Conn, userId: string, matchId: string): Promise<RematchInfo> {
  const [m] = await db.select().from(match).where(eq(match.id, matchId));
  const players = m ? await db.select({ p: matchPlayer, email: user.email }).from(matchPlayer).leftJoin(user, eq(user.id, matchPlayer.userId)).where(eq(matchPlayer.matchId, matchId)) : [];
  const mine = players.find((r) => r.p.userId === userId)?.p;
  const other = players.find((r) => r.p.userId !== userId)?.p;
  if (!m || !mine || !other || players.length !== 2) throw new PlayError("No match to play again.", 404);
  const competitive = m.source === "league" || m.source === "tournament" || (m.source === "queue" && m.rated);
  const guest = players.some((r) => isGuestEmail(r.email));
  const kind = other.userId === null ? (m.source === "ai" ? "bot" : null) : m.source === "custom" || m.source === "queue" ? "human" : null;
  if (competitive || guest || !kind || isBotLoop(matchId) || m.legacy || m.status === "aborted") throw new PlayError("This match can't be played again.", 409);
  return {
    matchId, kind, format: m.format, bestOf: m.bestOf, clock: m.clock,
    mine: { seat: mine.seat, userId, deckId: mine.deckId, deckVersionId: mine.deckVersionId },
    other: { seat: other.seat, userId: other.userId, name: other.name, deckId: other.deckId, deckVersionId: other.deckVersionId },
    active: ACTIVE.includes(m.status),
  };
}

/** Against TumbleBot: the same match again, with both decks (as they are now) and the same number of games. */
export async function rematchBot(db: Db, userId: string, matchId: string): Promise<string> {
  const r = await rematchInfo(db, userId, matchId);
  if (r.kind !== "bot" || !r.mine.deckId || !r.other.deckId) throw new PlayError("This match can't be played again.", 409);
  if (r.active) throw new PlayError("Finish your current match first.", 409);
  await assertFree(db, userId);
  const mine = await usableDeck(db, userId, r.mine.deckId, r.format, true);
  const ai = await usableDeck(db, userId, r.other.deckId, r.format, true);
  const id = newId();
  await db.transaction(async (tx) => {
    const [me] = await tx.select({ name: displayName }).from(user).where(eq(user.id, userId));
    await tx.insert(match).values({ id, format: r.format, bestOf: r.bestOf, clock: "none", source: "ai", rated: false, status: "starting" });
    await tx.insert(matchPlayer).values([
      { matchId: id, seat: 1, userId, name: me?.name ?? "?", deckId: mine.deckId, deckVersionId: mine.versionId },
      { matchId: id, seat: 2, userId: null, name: AI_NAME, deckId: ai.deckId, deckVersionId: ai.versionId },
    ]);
    await tx.update(openGame).set({ status: "cancelled" }).where(and(eq(openGame.status, "open"), eq(openGame.hostId, userId)));
    await tx.delete(queueEntry).where(eq(queueEntry.userId, userId));
  });
  await sendMatch(db, id);
  return id;
}

export interface RematchState {
  kind: "human" | "bot";
  opponent: string;
  bestOf: number;
  clock: string;
  /** choose: this player hasn't picked a deck; waiting: they have, the other hasn't; started: the new match is on. */
  status: "choose" | "waiting" | "started";
  matchId?: string;
}

const rematchClock = (bestOf: number, clock: string) => (CLOCK_CHOICES[bestOf]?.ids.includes(clock) ? clock : CLOCK_CHOICES[bestOf]!.default);

/** A human rematch: where it stands for this player. */
export async function rematchState(db: Db, userId: string, matchId: string): Promise<RematchState> {
  const r = await rematchInfo(db, userId, matchId);
  const base = { kind: r.kind, opponent: r.other.name, bestOf: r.bestOf, clock: rematchClock(r.bestOf, r.clock) };
  if (r.kind === "bot") return { ...base, status: "choose" };
  const [g] = await db.select().from(openGame).where(and(eq(openGame.rematchOf, matchId), eq(openGame.hostId, userId), ne(openGame.status, "cancelled"), ne(openGame.status, "declined"))).orderBy(desc(openGame.createdAt)).limit(1);
  if (g?.status === "started" && g.matchId) return { ...base, status: "started", matchId: g.matchId };
  // The other player picked first and started it with this player's open game cancelled by the match they made
  const [joined] = await db.select({ matchId: openGame.matchId }).from(openGame).where(and(eq(openGame.rematchOf, matchId), eq(openGame.invitedId, userId), eq(openGame.status, "started"))).limit(1);
  if (joined?.matchId) return { ...base, status: "started", matchId: joined.matchId };
  return { ...base, status: g?.status === "open" ? "waiting" : "choose" };
}

/**
 * A human rematch: the player picks a deck. If the other player has already picked, the match starts; else this pick waits as a
 * challenge to them (only this rematch's pick can be joined). Returns the new match's ID, or null while waiting.
 */
export async function rematchPick(db: Db, userId: string, matchId: string, deckId: string): Promise<string | null> {
  const r = await rematchInfo(db, userId, matchId);
  if (r.kind !== "human" || !r.other.userId) throw new PlayError("This match can't be played again.", 409);
  if (r.active) throw new PlayError("Finish your current match first.", 409);
  await assertFree(db, userId);
  const opponentId = r.other.userId;
  const started = await db.transaction(async (tx) => {
    const [theirs] = await tx.select().from(openGame).where(and(eq(openGame.rematchOf, matchId), eq(openGame.hostId, opponentId), eq(openGame.status, "open"))).for("update");
    if (theirs) {
      if (await activeMatchId(tx, opponentId)) throw new PlayError("Your opponent is in another match.", 409);
      const mine = await usableDeck(tx, userId, deckId, theirs.format, true);
      const [hv] = await tx.select({ entries: deckVersion.entries }).from(deckVersion).where(eq(deckVersion.id, theirs.hostDeckVersionId));
      const host: Seat = { userId: opponentId, deck: { deckId: theirs.hostDeckId, versionId: theirs.hostDeckVersionId, entries: hv!.entries } };
      const mid = await recordMatch(tx, { format: theirs.format, bestOf: theirs.bestOf, clock: theirs.clock, source: "custom" }, [host, { userId, deck: mine }]);
      await tx.update(openGame).set({ status: "started", matchId: mid }).where(eq(openGame.id, theirs.id));
      return mid;
    }
    // Nobody has picked yet: this pick waits, replacing an earlier one of this player's
    const d = await usableDeck(tx, userId, deckId, r.format, true);
    await tx.update(openGame).set({ status: "cancelled" }).where(and(eq(openGame.rematchOf, matchId), eq(openGame.hostId, userId), eq(openGame.status, "open")));
    await tx.insert(openGame).values({
      id: newId(), hostId: userId, hostDeckId: d.deckId, hostDeckVersionId: d.versionId, format: r.format, bestOf: r.bestOf, clock: rematchClock(r.bestOf, r.clock),
      invitedId: opponentId, rematchOf: matchId,
    });
    return null;
  });
  if (started) await sendMatch(db, started);
  playChanged();
  return started;
}

/** A player takes back their pick (or leaves the rematch). */
export async function rematchCancel(db: Db, userId: string, matchId: string): Promise<void> {
  await db.update(openGame).set({ status: "cancelled" }).where(and(eq(openGame.rematchOf, matchId), eq(openGame.hostId, userId), eq(openGame.status, "open")));
  playChanged();
}

export interface OpenGameView {
  id: string;
  host: string;
  hostUsername: string | null;
  hostId: string;
  invited: string | null;
  invitedId: string | null;
  format: string;
  bestOf: number;
  clock: string;
  locked: boolean;
  createdAt: string;
}

/** One open game, for its share page. */
export async function getOpenGame(db: Db, id: string) {
  const [g] = await db.select().from(openGame).where(eq(openGame.id, id));
  if (!g) return null;
  const [view] = await openGameViews(db, eq(openGame.id, id));
  return { ...view!, status: g.status, matchId: g.matchId };
}

async function openGameViews(db: Conn, where: ReturnType<typeof and>): Promise<OpenGameView[]> {
  const invited = sql<string | null>`(select coalesce(u2.display_username, u2.username, u2.name) from "user" u2 where u2.id = ${openGame.invitedId})`;
  const rows = await db
    .select({ g: openGame, host: displayName, hostUsername: user.username, invited })
    .from(openGame)
    .innerJoin(user, eq(user.id, openGame.hostId))
    .where(where)
    .orderBy(asc(openGame.createdAt));
  return rows.map(({ g, host, hostUsername, invited }) => ({
    id: g.id, host, hostUsername, hostId: g.hostId, invited, invitedId: g.invitedId, format: g.format, bestOf: g.bestOf, clock: g.clock,
    locked: g.passwordHash !== null, createdAt: g.createdAt.toISOString(),
  }));
}

// ── Queues ───────────────────────────────────────────────────────────────

/** Joins a queue, or starts a match with the player who has waited longest. Returns the match ID if one started. */
export async function joinQueue(db: Db, userId: string, queueId: string, deckId: string): Promise<string | null> {
  const q = queueById(queueId);
  if (!q) throw new PlayError("Unknown queue.", 404);
  if (!q.open) throw new PlayError(`${q.label} play hasn't started yet.`, 409);
  if (q.source === "league") return joinLeagueQueue(db, userId);
  await assertFree(db, userId);
  const mine = await usableDeck(db, userId, deckId, q.format, true);
  const matchId = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"queue:" + q.id}))`);
    await tx.delete(queueEntry).where(eq(queueEntry.userId, userId));
    const [other] = await tx.select().from(queueEntry).where(and(eq(queueEntry.queue, q.id), ne(queueEntry.userId, userId))).orderBy(asc(queueEntry.joinedAt)).limit(1);
    if (!other) {
      await tx.insert(queueEntry).values({ userId, queue: q.id, deckId: mine.deckId, deckVersionId: mine.versionId });
      return null;
    }
    const [ov] = await tx.select({ entries: deckVersion.entries }).from(deckVersion).where(eq(deckVersion.id, other.deckVersionId));
    const them: Seat = { userId: other.userId, deck: { deckId: other.deckId, versionId: other.deckVersionId, entries: ov!.entries } };
    return recordMatch(tx, { format: q.format, bestOf: q.bestOf, clock: q.clock, source: q.source, rated: q.rated, queue: q.id }, [them, { userId, deck: mine }]);
  });
  if (matchId) await sendMatch(db, matchId);
  else playChanged();
  return matchId;
}

export async function leaveQueue(db: Db, userId: string): Promise<void> {
  await db.delete(queueEntry).where(eq(queueEntry.userId, userId));
  playChanged();
}

/** Removes queue entries and open games of players who have had no site tab open for a minute. */
export async function sweepAway(db: Db, now = Date.now()): Promise<void> {
  const queued = await db.select({ id: queueEntry.userId }).from(queueEntry);
  const hosts = await db.select({ id: openGame.hostId }).from(openGame).where(eq(openGame.status, "open"));
  const away = [...new Set([...queued, ...hosts].map((r) => r.id))].filter((id) => isAway(id, AWAY_MS, now));
  if (!away.length) return;
  await db.delete(queueEntry).where(inArray(queueEntry.userId, away));
  await db.update(openGame).set({ status: "cancelled" }).where(and(eq(openGame.status, "open"), inArray(openGame.hostId, away)));
  playChanged();
}

// ── Game server events ───────────────────────────────────────────────────

export type GameServerEvent =
  | { type: "match_started"; matchId: string }
  | ({ type: "game_ended"; matchId: string; game: number; winnerSeat: number | null; reason: string; log: string[] } & GameFacts)
  | { type: "match_ended"; matchId: string; winnerSeat: number | null; reason: string }
  | { type: "bug"; matchId: string; message: string; details?: string };

const GAME_REASONS = ["game_loss", "concede", "timeout", "disconnect", "draw"];
const MATCH_REASONS = [...GAME_REASONS, "abandoned"];

/** Applies an event from the game server. Repeated events change nothing. False when the match is unknown. */
export async function applyEvent(db: Db, e: GameServerEvent): Promise<boolean> {
  if (e.type === "bug") {
    // Filed before the match is looked up: the report is wanted whatever state the match is in
    await addBugReport(db, { source: "game", reporter: "TumbleBot", matchId: e.matchId, message: String(e.message ?? ""), details: String(e.details ?? "") });
    return true;
  }
  const [m] = await db.select().from(match).where(eq(match.id, e.matchId));
  if (!m) return false;
  if (m.status === "finished" || m.status === "aborted") return true;
  const seats = (await db.select({ seat: matchPlayer.seat }).from(matchPlayer).where(eq(matchPlayer.matchId, m.id))).map((r) => r.seat);
  const validSeat = (s: number | null) => s === null || seats.includes(s);

  if (e.type === "match_started") {
    await db.update(match).set({ status: "playing", startedAt: m.startedAt ?? new Date() }).where(eq(match.id, m.id));
  } else if (e.type === "game_ended") {
    if (!Number.isInteger(e.game) || e.game < 1 || !validSeat(e.winnerSeat) || !GAME_REASONS.includes(e.reason)) throw new PlayError("Bad game_ended event.");
    await db.transaction(async (tx) => {
      // A loop plays thousands of games: their logs are not kept
      const inserted = await tx.insert(matchGame).values({ matchId: m.id, gameNo: e.game, winnerSeat: e.winnerSeat, reason: e.reason, log: isBotLoop(m.id) ? [] : (e.log ?? []).map(String) })
        .onConflictDoNothing().returning({ n: matchGame.gameNo });
      if (inserted.length && e.winnerSeat !== null) {
        await tx.update(matchPlayer).set({ gamesWon: sql`${matchPlayer.gamesWon} + 1` }).where(and(eq(matchPlayer.matchId, m.id), eq(matchPlayer.seat, e.winnerSeat)));
      }
      await tx.update(match).set({ status: "playing", startedAt: m.startedAt ?? new Date() }).where(eq(match.id, m.id));
      if (inserted.length) {
        await recordGameStat(tx, m.id, { gameNo: e.game, winnerSeat: e.winnerSeat, reason: e.reason, facts: e });
        await rateBotGame(tx, m.id, e.winnerSeat); // TumbleBot against itself, in an admin's repeating match
      }
    });
    if (isBotLoop(m.id)) (await import("./bot-loop")).endLoopForUpdate(db, m.id);
  } else if (e.type === "match_ended") {
    if (!validSeat(e.winnerSeat) || !MATCH_REASONS.includes(e.reason)) throw new PlayError("Bad match_ended event.");
    const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(matchGame).where(eq(matchGame.matchId, m.id))) as [{ n: number }];
    const finished = n > 0 || e.winnerSeat !== null;
    await db.transaction(async (tx) => {
      await tx.update(match).set({ status: finished ? "finished" : "aborted", winnerSeat: e.winnerSeat, endReason: e.reason, finishedAt: new Date() }).where(eq(match.id, m.id));
      if (finished) {
        await tx.update(matchPlayer).set({ result: e.winnerSeat === null ? "draw" : sql`case when ${matchPlayer.seat} = ${e.winnerSeat} then 'win' else 'loss' end` })
          .where(eq(matchPlayer.matchId, m.id));
        if (m.rated && e.winnerSeat !== null) await rateMatch(tx, m.id);
        await rateBotMatch(tx, m.id, e.winnerSeat); // two TumbleBots in a tournament
      }
      if (m.source === "league") await afterLeagueMatch(tx, m.id);
    });
    if (isBotLoop(m.id)) await (await import("./bot-loop")).unlinkLoopDecks(db, m.id);
  } else {
    throw new PlayError("Unknown event type.");
  }
  playChanged();
  return true;
}

/**
 * The game server keeps matches in memory, so a restart loses them. When it reports no match in progress, every match the
 * site still has as starting or playing (older than a minute, so a late final event can arrive) is over: it is closed with
 * no result, so the player's page stops showing it as in progress. Returns how many were closed.
 */
export async function closeLostMatches(db: Db, now = new Date()): Promise<number> {
  if ((await gameServerMatchCount()) !== 0) return 0;
  const closed = await db.update(match).set({ status: "aborted", endReason: "abandoned", finishedAt: now })
    .where(and(inArray(match.status, ["starting", "playing"]), lt(match.createdAt, new Date(now.getTime() - 60_000))))
    .returning({ id: match.id });
  for (const c of closed) if (isBotLoop(c.id)) await (await import("./bot-loop")).unlinkLoopDecks(db, c.id);
  if (closed.length) playChanged();
  return closed.length;
}

// ── Views ────────────────────────────────────────────────────────────────

export interface PlayState {
  online: { id: string; name: string; username: string | null }[];
  /** Per queue: players waiting, and players in its unfinished matches. */
  queues: Record<string, { waiting: number; playing: number }>;
  playing: number;
  /** Public open games, and challenges from or to the viewer. */
  games: OpenGameView[];
  /** Upcoming and running tournaments, and the viewer's part in them. */
  tournaments: TournamentStrip[];
  /** While a card update pauses new games: what to tell players. */
  maintenance?: string | null;
  /** Matches in progress that anyone may watch (not ranked or league), newest first. */
  live: { id: string; source: string; players: { name: string; gamesWon: number }[] }[];
  me: null | {
    id: string;
    username: string | null;
    queue: { id: string; since: string } | null;
    match: { id: string; status: string; opponent: string } | null;
    /** The league run in progress. */
    leagueRun: MyRun | null;
    /** The viewer's shown rating and ladder place in each format with a ranked queue. */
    ratings: PlayerRating[];
  };
}

/** Matches in progress that can be watched, with their players and score. */
async function liveMatches(db: Db): Promise<PlayState["live"]> {
  const rows = await db.select({ id: match.id, source: match.source, createdAt: match.createdAt }).from(match)
    .where(and(inArray(match.status, ACTIVE), or(gt(match.createdAt, new Date(Date.now() - MATCH_STALE_MS)), like(match.id, `${BOT_LOOP_PREFIX}%`)), ne(match.source, "queue"), ne(match.source, "league")))
    .orderBy(desc(match.createdAt)).limit(30);
  if (!rows.length) return [];
  const seats = await db.select({ matchId: matchPlayer.matchId, seat: matchPlayer.seat, name: matchPlayer.name, gamesWon: matchPlayer.gamesWon }).from(matchPlayer)
    .where(inArray(matchPlayer.matchId, rows.map((r) => r.id))).orderBy(asc(matchPlayer.seat));
  return rows.filter((r) => spectatable(r.source)).map((r) => ({
    id: r.id, source: r.source,
    players: seats.filter((p) => p.matchId === r.id).map((p) => ({ name: p.name, gamesWon: p.gamesWon })),
  }));
}

/** What the play menu shows `viewerId` (null = a visitor). */
export async function playState(db: Db, viewerId: string | null): Promise<PlayState> {
  const ids = onlineIds();
  const online = ids.length ? await db.select({ id: user.id, name: displayName, username: user.username }).from(user).where(inArray(user.id, ids)).orderBy(asc(displayName)) : [];
  const recent = gt(match.createdAt, new Date(Date.now() - MATCH_STALE_MS));
  const waiting = await db.select({ queue: queueEntry.queue, n: sql<number>`count(*)::int` }).from(queueEntry).groupBy(queueEntry.queue);
  const playingIn = await db.select({ queue: match.queue, n: sql<number>`count(*)::int` }).from(matchPlayer)
    .innerJoin(match, eq(match.id, matchPlayer.matchId)).where(and(inArray(match.status, ACTIVE), recent)).groupBy(match.queue);
  const queues = Object.fromEntries(QUEUES.map((q) => [q.id, {
    waiting: waiting.find((c) => c.queue === q.id)?.n ?? 0,
    playing: playingIn.find((c) => c.queue === q.id)?.n ?? 0,
  }]));
  const [{ playing }] = (await db.select({ playing: sql<number>`count(*)::int` }).from(match)
    .where(and(inArray(match.status, ACTIVE), gt(match.createdAt, new Date(Date.now() - MATCH_STALE_MS))))) as [{ playing: number }];
  const visible = viewerId
    ? or(isNull(openGame.invitedId), eq(openGame.invitedId, viewerId), eq(openGame.hostId, viewerId))
    : isNull(openGame.invitedId);
  const games = await openGameViews(db, and(eq(openGame.status, "open"), visible));
  const tournaments = await tournamentStrip(db, viewerId);
  const paused = maintenance();
  const live = await liveMatches(db);
  if (!viewerId) return { online, queues, playing, games, tournaments, maintenance: paused, live, me: null };

  const [q] = await db.select().from(queueEntry).where(eq(queueEntry.userId, viewerId));
  const [u] = await db.select({ username: user.username }).from(user).where(eq(user.id, viewerId));
  const mid = await activeMatchId(db, viewerId);
  let current: NonNullable<PlayState["me"]>["match"] = null;
  if (mid) {
    const [row] = await db.select({ status: match.status, opponent: matchPlayer.name }).from(match)
      .innerJoin(matchPlayer, eq(matchPlayer.matchId, match.id))
      .where(and(eq(match.id, mid), or(isNull(matchPlayer.userId), ne(matchPlayer.userId, viewerId))));
    current = { id: mid, status: row?.status ?? "starting", opponent: row?.opponent ?? "?" };
  }
  return { online, queues, playing, games, tournaments, maintenance: paused, live, me: { id: viewerId, username: u?.username ?? null, queue: q ? { id: q.queue, since: q.joinedAt.toISOString() } : null, match: current, leagueRun: await myRun(db, viewerId), ratings: await playerRatings(db, viewerId, [...new Set(QUEUES.filter((x) => x.rated).map((x) => x.format))]) } };
}

export interface MatchView {
  id: string;
  format: string;
  bestOf: number;
  clock: string;
  source: string;
  rated: boolean;
  legacy: boolean;
  status: string;
  winnerSeat: number | null;
  endReason: string | null;
  tournamentId: string | null;
  tournamentName: string | null;
  /** Old matches: the Challonge page of the tournament. */
  challongeUrl: string | null;
  roundNo: number | null;
  createdAt: Date;
  finishedAt: Date | null;
  players: {
    seat: number; userId: string | null; name: string; username: string | null; deckId: string | null; deckName: string | null; deckVisibility: string;
    deckOwnerId: string | null; versionNo: number | null; gamesWon: number; result: string | null; shownBefore: number | null; shownAfter: number | null;
    /** League matches: the run has ended, so its deck is public. */
    runEnded: boolean;
  }[];
  games: { gameNo: number; winnerSeat: number | null; reason: string; log: string[] }[];
}

export async function getMatch(db: Db, id: string): Promise<MatchView | null> {
  const [row] = await db
    .select({ m: match, tournamentName: tournament.name, legacy: tournament.legacy, tournamentStatus: tournament.status })
    .from(match)
    .leftJoin(tournament, eq(tournament.id, match.tournamentId))
    .where(eq(match.id, id));
  if (!row) return null;
  const { m } = row;
  const players = await db
    .select({
      seat: matchPlayer.seat, userId: matchPlayer.userId, name: matchPlayer.name, username: user.username, deckId: matchPlayer.deckId,
      deckName: deck.name, deckVisibility: deck.visibility, deckOwnerId: deck.ownerId, deckDeleted: deck.deletedAt, versionNo: deckVersion.versionNo,
      gamesWon: matchPlayer.gamesWon, result: matchPlayer.result, shownBefore: matchPlayer.shownBefore, shownAfter: matchPlayer.shownAfter,
      runStatus: leagueRun.status,
    })
    .from(matchPlayer)
    .leftJoin(deck, eq(deck.id, matchPlayer.deckId))
    .leftJoin(deckVersion, eq(deckVersion.id, matchPlayer.deckVersionId))
    .leftJoin(user, eq(user.id, matchPlayer.userId))
    .leftJoin(leagueRun, eq(leagueRun.id, matchPlayer.leagueRunId))
    .where(eq(matchPlayer.matchId, id))
    .orderBy(asc(matchPlayer.seat));
  const games = await db.select().from(matchGame).where(eq(matchGame.matchId, id)).orderBy(asc(matchGame.gameNo));
  return {
    ...m,
    tournamentName: row.tournamentName,
    challongeUrl: row.legacy?.challongeUrl ?? null,
    players: players.map(({ deckDeleted, runStatus, ...p }) => ({ ...p, deckVisibility: !p.deckId ? "none" : deckDeleted ? "deleted" : p.deckVisibility ?? "private", runEnded: runStatus === "ended" || row.tournamentStatus === "running" || row.tournamentStatus === "finished" })),
    games: games.map((g) => ({ gameNo: g.gameNo, winnerSeat: g.winnerSeat, reason: g.reason, log: g.log })),
  };
}

export interface HistoryRow {
  id: string;
  format: string;
  bestOf: number;
  source: string;
  status: string;
  result: string | null;
  gamesWon: number;
  opponentGames: number;
  opponent: string;
  opponentUsername: string | null;
  createdAt: Date;
  /** Tournament matches: the tournament, and the Challonge page of an old one. */
  tournamentId: string | null;
  tournamentName: string | null;
  challongeUrl: string | null;
  /** Rated matches: the shown rating before and after. */
  shownBefore: number | null;
  shownAfter: number | null;
}

/** The user's matches, newest first. */
export async function matchHistory(db: Db, userId: string, limit = 50): Promise<HistoryRow[]> {
  const rows = await db
    .select({ m: match, me: matchPlayer, tournamentName: tournament.name, legacy: tournament.legacy })
    .from(matchPlayer)
    .innerJoin(match, eq(match.id, matchPlayer.matchId))
    .leftJoin(tournament, eq(tournament.id, match.tournamentId))
    .where(eq(matchPlayer.userId, userId))
    .orderBy(desc(match.createdAt))
    .limit(limit);
  if (!rows.length) return [];
  const others = await db
    .select({ matchId: matchPlayer.matchId, seat: matchPlayer.seat, name: matchPlayer.name, username: user.username, gamesWon: matchPlayer.gamesWon })
    .from(matchPlayer)
    .leftJoin(user, eq(user.id, matchPlayer.userId))
    .where(inArray(matchPlayer.matchId, rows.map((r) => r.m.id)));
  return rows.map(({ m, me, tournamentName, legacy }) => {
    const o = others.find((x) => x.matchId === m.id && x.seat !== me.seat);
    return {
      id: m.id, format: m.format, bestOf: m.bestOf, source: m.source, status: m.status, result: me.result, gamesWon: me.gamesWon,
      opponentGames: o?.gamesWon ?? 0, opponent: o?.name ?? "?", opponentUsername: o?.username ?? null, createdAt: m.createdAt,
      tournamentId: m.tournamentId, tournamentName, challongeUrl: legacy?.challongeUrl ?? null, shownBefore: me.shownBefore, shownAfter: me.shownAfter,
    };
  });
}
