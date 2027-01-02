import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { FORMATS } from "@tbld/rules";
import type { Db } from "@/db";
import { publishTournamentDecks } from "./decks";
import { deck, deckVersion, legacyUser, match, matchGame, matchPlayer, tournament, tournamentPlayer, tournamentRound, tournamentTemplate, user } from "@/db/schema";
import { gameServer } from "./game-server";
import * as P from "./pairing";
import { maintenance } from "./maintenance";
import { pickBotDecks } from "./bot-ratings";
import { botChoiceDecks, displayName, PlayError, recordMatch, sendMatch, usableDeck, type Seat, type Tx } from "./play";
import { playChanged } from "./play-bus";
import { PLAY_FORMATS } from "./play-config";
import { rateMatch, ratingsFor } from "./ratings";
import {
  BOT_FILLS, BOT_MAX, botsNeeded, CHECK_IN_MS, GRAND_FINAL_BEST_OF, GRAND_FINAL_CLOCK, MIN_PLAYERS, NEXT_ROUND_MS, REMOVE_MISSING_MS, swissRoundsFor, TOURNAMENT_BEST_OF, TOURNAMENT_CLOCK, TOURNAMENT_TZ,
  VOTE_AFTER_MS, WEEKLY_LEAD_MS,
} from "./tournament-config";

/**
 * Tournaments (docs/spec-tournaments.md): weekly templates, registration and check-in, the start with missing
 * players, rounds paired on the game server, results, places and stars. `tournamentTick` moves every live
 * tournament along; the web app runs it every 15 seconds.
 */

type Conn = Db | Tx;
type T = typeof tournament.$inferSelect;
type TP = typeof tournamentPlayer.$inferSelect;

/** What the pairings call a player: the user's id, or "bot:<entry id>" for a TumbleBot. */
const keyOf = (p: Pick<TP, "userId" | "bot" | "id">): string | null => p.userId ?? (p.bot ? `bot:${p.id}` : null);

const newId = () => randomBytes(9).toString("base64url");
const LIVE = ["upcoming", "waiting", "running"];
const ACTIVE_MATCH = ["starting", "playing"];

// ── Roles ────────────────────────────────────────────────────────────────

/** Organisers and admins create and run tournaments. Roles are the user's comma-separated `role`. */
export async function isOrganiser(db: Conn, userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  const [u] = await db.select({ role: user.role }).from(user).where(eq(user.id, userId));
  return (u?.role ?? "").split(",").map((r) => r.trim()).some((r) => r === "admin" || r === "organiser");
}

/** The site owner's account (username "tumbles") is always an admin; the timer makes sure of it. */
export const OWNER_USERNAME = "tumbles";

export async function ensureOwnerAdmin(db: Conn): Promise<void> {
  const [u] = await db.select({ id: user.id, role: user.role }).from(user).where(sql`lower(${user.username}) = ${OWNER_USERNAME}`);
  if (!u) return;
  const roles = (u.role ?? "").split(",").map((r) => r.trim()).filter(Boolean);
  if (roles.includes("admin")) return;
  await db.update(user).set({ role: [...roles.filter((r) => r !== "organiser"), "admin"].join(",") }).where(eq(user.id, u.id));
}

export async function isAdmin(db: Conn, userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  const [u] = await db.select({ role: user.role }).from(user).where(eq(user.id, userId));
  return (u?.role ?? "").split(",").map((r) => r.trim()).includes("admin");
}

/** An admin sets another user's role: none, organiser or admin. */
export async function setUserRole(db: Conn, adminId: string, username: string, role: string): Promise<void> {
  if (!(await isAdmin(db, adminId))) throw new PlayError("Only admins can do that.", 403);
  if (!["", "organiser", "admin"].includes(role)) throw new PlayError("Unknown role.", 400);
  const [u] = await db.select({ id: user.id }).from(user).where(sql`lower(${user.username}) = ${username.toLowerCase()}`);
  if (!u) throw new PlayError("No player with that username.", 404);
  if (username.toLowerCase() === OWNER_USERNAME && role !== "admin") throw new PlayError("The owner account stays an admin.", 400);
  await db.update(user).set({ role: role || null }).where(eq(user.id, u.id));
}

export async function listStaff(db: Conn) {
  const rows = await db.select({ username: user.username, name: user.displayUsername, role: user.role }).from(user).where(isNotNull(user.role));
  return rows.filter((r) => r.username && r.role);
}

async function assertOrganiser(db: Conn, userId: string) {
  if (!(await isOrganiser(db, userId))) throw new PlayError("Only organisers can do that.", 403);
}

// ── Time zones ───────────────────────────────────────────────────────────

function zoneParts(ms: number, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(ms);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute"), second: get("second") };
}

/** The instant at which the wall clock in `tz` shows y-m-d h:mi. */
export function zonedTime(y: number, m: number, d: number, h: number, mi: number, tz = TOURNAMENT_TZ): Date {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const offset = (ms: number) => {
    const p = zoneParts(ms, tz);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
  };
  const first = guess - offset(guess);
  return new Date(guess - offset(first));
}

/** The starts of a weekly template in (from, to]. */
export function weeklyStarts(weekday: number, time: string, from: number, to: number, tz = TOURNAMENT_TZ): Date[] {
  const [h, mi] = time.split(":").map(Number) as [number, number];
  const today = zoneParts(from, tz);
  const out: Date[] = [];
  for (let i = -1; i <= Math.ceil((to - from) / 86_400_000) + 1; i++) {
    const day = new Date(Date.UTC(today.year, today.month - 1, today.day + i));
    if (day.getUTCDay() !== weekday) continue;
    const t = zonedTime(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), h, mi, tz);
    if (t.getTime() > from && t.getTime() <= to) out.push(t);
  }
  return out;
}

// ── Organisers: tournaments and weekly templates ─────────────────────────

export interface TournamentInput {
  name: string;
  description: string;
  format: string;
  structure: string;
  seeding: string;
  topCut: number;
  swissRounds: number | null;
  startsAt: Date;
  /** TumbleBot settings; none by default. */
  botMin?: number;
  botFill?: string;
}

const text = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");

/** A tournament form as the API receives it. */
export function tournamentInput(b: Record<string, unknown>): TournamentInput {
  return {
    name: text(b.name), description: text(b.description, 4000), format: text(b.format) || "standard", structure: text(b.structure),
    seeding: text(b.seeding) || "random", topCut: Number(b.topCut) || 0,
    swissRounds: b.swissRounds === null || b.swissRounds === "" || b.swissRounds === undefined ? null : Number(b.swissRounds), startsAt: new Date(text(b.startsAt)),
    botMin: Number(b.botMin) || 0, botFill: text(b.botFill) || "none",
  };
}

function checkInput(i: TournamentInput) {
  if (!i.name.trim()) throw new PlayError("Give the tournament a name.");
  if (!(PLAY_FORMATS as readonly string[]).includes(i.format) || !(i.format in FORMATS)) throw new PlayError("That format can't be played online yet.");
  if (!["single_elim", "double_elim", "swiss"].includes(i.structure)) throw new PlayError("Single elimination, double elimination or Swiss.");
  if (!["random", "rating"].includes(i.seeding)) throw new PlayError("Random seeding or seeding by rating.");
  if (![0, 4, 8].includes(i.topCut) || (i.structure !== "swiss" && i.topCut)) throw new PlayError("A top cut is none, 4 or 8, and only for Swiss.");
  if (i.swissRounds !== null && (!Number.isInteger(i.swissRounds) || i.swissRounds < 1 || i.swissRounds > 15)) throw new PlayError("Swiss rounds: 1 to 15.");
  if (Number.isNaN(i.startsAt.getTime())) throw new PlayError("Choose a start time.");
  checkBots(i);
}

function checkBots(i: { botMin?: number; botFill?: string }) {
  const min = i.botMin ?? 0;
  if (!Number.isInteger(min) || min < 0 || min > BOT_MAX) throw new PlayError(`Minimum TumbleBots: 0 to ${BOT_MAX}.`);
  if (!(BOT_FILLS as readonly string[]).includes(i.botFill ?? "none")) throw new PlayError("Unknown TumbleBot setting.");
}

export async function createTournament(db: Db, actorId: string, input: TournamentInput, now = Date.now()): Promise<string> {
  await assertOrganiser(db, actorId);
  checkInput(input);
  if (input.startsAt.getTime() <= now) throw new PlayError("The start time has passed.");
  const id = newId();
  await db.insert(tournament).values({
    id, kind: "planned", name: input.name.trim(), description: input.description, format: input.format, structure: input.structure, seeding: input.seeding,
    topCut: input.structure === "swiss" ? input.topCut : 0, swissRounds: input.structure === "swiss" ? input.swissRounds : null, startsAt: input.startsAt, createdBy: actorId,
    botMin: input.botMin, botFill: input.botFill,
  });
  playChanged();
  return id;
}

/** An organiser edits a tournament until it starts. A weekly one keeps its structure. */
export async function editTournament(db: Db, actorId: string, id: string, input: TournamentInput): Promise<void> {
  await assertOrganiser(db, actorId);
  const t = await mustGet(db, id);
  if (t.status !== "upcoming") throw new PlayError("A tournament can only be edited until it starts.", 409);
  checkInput(t.kind === "weekly" ? { ...input, structure: "single_elim", seeding: "random", topCut: 0, swissRounds: null } : input);
  await db.update(tournament).set(t.kind === "weekly"
    ? { name: input.name.trim(), description: input.description, startsAt: input.startsAt, botMin: input.botMin, botFill: input.botFill }
    : { botMin: input.botMin, botFill: input.botFill, name: input.name.trim(), description: input.description, format: input.format, structure: input.structure, seeding: input.seeding, topCut: input.structure === "swiss" ? input.topCut : 0, swissRounds: input.structure === "swiss" ? input.swissRounds : null, startsAt: input.startsAt })
    .where(eq(tournament.id, id));
  playChanged();
}

export async function cancelTournament(db: Db, actorId: string, id: string, reason = "Cancelled by an organiser."): Promise<void> {
  await assertOrganiser(db, actorId);
  const t = await mustGet(db, id);
  if (!LIVE.includes(t.status)) throw new PlayError("That tournament is over.", 409);
  const live = await db.update(match).set({ status: "aborted", endReason: "cancelled", finishedAt: new Date() })
    .where(and(eq(match.tournamentId, id), inArray(match.status, ACTIVE_MATCH))).returning({ id: match.id });
  await db.update(tournament).set({ status: "cancelled", cancelReason: reason, finishedAt: new Date() }).where(eq(tournament.id, id));
  for (const m of live) await gameServer().deleteMatch(m.id).catch((e) => console.error("delete match", m.id, e));
  playChanged();
}

export interface TemplateInput {
  name: string;
  description: string;
  format: string;
  weekday: number;
  time: string;
  botMin?: number;
  botFill?: string;
}

function checkTemplate(i: TemplateInput) {
  if (!i.name.trim()) throw new PlayError("Give the template a name.");
  if (!(PLAY_FORMATS as readonly string[]).includes(i.format)) throw new PlayError("That format can't be played online yet.");
  if (!Number.isInteger(i.weekday) || i.weekday < 0 || i.weekday > 6) throw new PlayError("Choose a day of the week.");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(i.time)) throw new PlayError("Time as HH:MM.");
  checkBots(i);
}

export async function saveTemplate(db: Db, actorId: string, id: string | null, input: TemplateInput & { active?: boolean }, now = Date.now()): Promise<string> {
  await assertOrganiser(db, actorId);
  checkTemplate(input);
  const values = { name: input.name.trim(), description: input.description, format: input.format, weekday: input.weekday, time: input.time, active: input.active ?? true, botMin: input.botMin, botFill: input.botFill };
  const tid = id ?? newId();
  if (id) await db.update(tournamentTemplate).set(values).where(eq(tournamentTemplate.id, id));
  else await db.insert(tournamentTemplate).values({ id: tid, ...values, createdBy: actorId });
  await createWeekly(db, now);
  playChanged();
  return tid;
}

export async function listTemplates(db: Db) {
  return db.select().from(tournamentTemplate).orderBy(asc(tournamentTemplate.weekday), asc(tournamentTemplate.time));
}

/** Creates each active template's tournaments that start within the next 7 days. */
export async function createWeekly(db: Conn, now = Date.now()): Promise<boolean> {
  const templates = await db.select().from(tournamentTemplate).where(eq(tournamentTemplate.active, true));
  let added = false;
  for (const tpl of templates) {
    for (const startsAt of weeklyStarts(tpl.weekday, tpl.time, now, now + WEEKLY_LEAD_MS)) {
      const r = await db.insert(tournament).values({
        id: newId(), kind: "weekly", name: tpl.name, description: tpl.description, format: tpl.format, structure: "single_elim", seeding: "random",
        startsAt, templateId: tpl.id, createdBy: tpl.createdBy, botMin: tpl.botMin, botFill: tpl.botFill,
      }).onConflictDoNothing().returning({ id: tournament.id });
      added ||= r.length > 0;
    }
  }
  return added;
}

/** An organiser removes a player. Once the tournament is running the player is dropped from later rounds. */
export async function removePlayer(db: Db, actorId: string, id: string, playerId: number): Promise<void> {
  await assertOrganiser(db, actorId);
  const t = await mustGet(db, id);
  if (!LIVE.includes(t.status)) throw new PlayError("That tournament is over.", 409);
  const now = new Date();
  await db.update(tournamentPlayer).set(t.status === "running" ? { removedAt: now, droppedAt: now } : { removedAt: now })
    .where(and(eq(tournamentPlayer.id, playerId), eq(tournamentPlayer.tournamentId, id)));
  await advance(db, id);
  playChanged();
}

/** An organiser sets a deck's stars for a finished tournament (null: back to the computed stars). */
export async function setStars(db: Db, actorId: string, id: string, playerId: number, stars: number | null): Promise<void> {
  await assertOrganiser(db, actorId);
  const t = await mustGet(db, id);
  if (t.status !== "finished" || t.kind === "legacy") throw new PlayError("Stars are set once the tournament has finished.", 409);
  if (stars !== null && (!Number.isInteger(stars) || stars < 0 || stars > 5)) throw new PlayError("Stars: 0 to 5.");
  const [p] = await db.update(tournamentPlayer).set({ starsOverride: stars })
    .where(and(eq(tournamentPlayer.id, playerId), eq(tournamentPlayer.tournamentId, id))).returning({ deckId: tournamentPlayer.deckId });
  if (p?.deckId) await updateDeckStars(db, [p.deckId]);
}

/**
 * An organiser enters or corrects a match result, until the next round is paired (or, in a finished
 * tournament, for its last round). Standings, places and stars follow.
 */
export async function setResult(db: Db, actorId: string, id: string, matchId: string, winnerId: string, winnerGames: number, loserGames: number): Promise<void> {
  await assertOrganiser(db, actorId);
  const t = await mustGet(db, id);
  if (t.status !== "running" && t.status !== "finished") throw new PlayError("That tournament isn't running.", 409);
  const [m] = await db.select().from(match).where(and(eq(match.id, matchId), eq(match.tournamentId, id)));
  if (!m) throw new PlayError("Not a match of this tournament.", 404);
  const [{ last }] = (await db.select({ last: sql<number>`max(${tournamentRound.roundNo})::int` }).from(tournamentRound).where(eq(tournamentRound.tournamentId, id))) as [{ last: number }];
  const need = Math.floor(m.bestOf / 2) + 1;
  if (!Number.isInteger(winnerGames) || !Number.isInteger(loserGames) || winnerGames < 1 || winnerGames > need || loserGames < 0 || loserGames >= Math.min(need, winnerGames)) {
    throw new PlayError(need === 3 ? "Games: 3–0, 3–1 or 3–2." : "Games: 2–0, 2–1 or 1–0.");
  }
  if (m.roundNo !== last) throw new PlayError("The next round has been paired: this result can't change now.", 409);
  const seats = await db.select().from(matchPlayer).where(eq(matchPlayer.matchId, matchId));
  const bots = new Map((await db.select().from(tournamentPlayer).where(and(eq(tournamentPlayer.tournamentId, id), eq(tournamentPlayer.bot, true)))).map((p) => [p.name, keyOf(p)]));
  const win = seats.find((s) => (s.userId ?? bots.get(s.name)) === winnerId);
  if (!win) throw new PlayError("The winner must be one of the match's players.");
  // Seat 1 of a Grand Final came through the winners bracket and has a game from the start
  if (m.bestOf === GRAND_FINAL_BEST_OF && win.seat !== 1 && loserGames < 1) throw new PlayError("The winners-bracket player starts with one game win.");
  const wasLive = ACTIVE_MATCH.includes(m.status);
  await db.transaction(async (tx) => {
    await tx.update(match).set({ status: "finished", winnerSeat: win.seat, endReason: "organiser", finishedAt: m.finishedAt ?? new Date() }).where(eq(match.id, matchId));
    for (const s of seats) {
      const won = s.seat === win.seat;
      await tx.update(matchPlayer).set({ gamesWon: won ? winnerGames : loserGames, result: won ? "win" : "loss" })
        .where(and(eq(matchPlayer.matchId, matchId), eq(matchPlayer.seat, s.seat)));
    }
    if (m.rated) await rateMatch(tx, matchId);
  });
  if (wasLive) await gameServer().deleteMatch(matchId).catch((e) => console.error("delete match", matchId, e));
  if (t.status === "finished") {
    await db.transaction(async (tx) => finish(tx, t, await loadState(tx, id), t.finishedAt?.getTime() ?? Date.now()));
  }
  playChanged();
}

// ── Players: registration, check-in, the start vote, dropping ────────────

async function mustGet(db: Conn, id: string): Promise<T> {
  const [t] = await db.select().from(tournament).where(eq(tournament.id, id));
  if (!t) throw new PlayError("No such tournament.", 404);
  return t;
}

const checkInOpen = (t: T, now: number) => now >= t.startsAt.getTime() - CHECK_IN_MS;

/**
 * Registers with a saved deck (its current version), or changes the registered deck or version. New players
 * register until the scheduled start; during check-in they are checked in at once. Changes are allowed until
 * the first match is created.
 */
export async function register(db: Db, userId: string, id: string, deckId: string, now = Date.now()): Promise<void> {
  await db.transaction(async (tx) => registerLocked(tx, userId, id, deckId, now));
  playChanged();
}

/** The tournament, its row held until the transaction ends: it can't start in the meantime. */
async function lockTournament(tx: Tx, id: string): Promise<T> {
  const [t] = await tx.select().from(tournament).where(eq(tournament.id, id)).for("update");
  if (!t) throw new PlayError("No such tournament.", 404);
  return t;
}

async function registerLocked(db: Tx, userId: string, id: string, deckId: string, now: number): Promise<void> {
  const t = await lockTournament(db, id);
  const [mine] = await db.select().from(tournamentPlayer).where(and(eq(tournamentPlayer.tournamentId, id), eq(tournamentPlayer.userId, userId)));
  const changing = mine && !mine.removedAt && (t.status === "upcoming" || t.status === "waiting");
  if (!changing && (t.status !== "upcoming" || now >= t.startsAt.getTime())) throw new PlayError("Registration has closed.", 409);
  const d = await usableDeck(db, userId, deckId, t.format);
  const [u] = await db.select({ name: displayName }).from(user).where(eq(user.id, userId));
  if (mine) {
    await db.update(tournamentPlayer).set({ deckId: d.deckId, deckVersionId: d.versionId, removedAt: null, checkedInAt: mine.checkedInAt ?? (checkInOpen(t, now) ? new Date(now) : null) })
      .where(eq(tournamentPlayer.id, mine.id));
  } else {
    await db.insert(tournamentPlayer).values({ tournamentId: id, userId, name: u?.name ?? "?", deckId: d.deckId, deckVersionId: d.versionId, checkedInAt: checkInOpen(t, now) ? new Date(now) : null });
  }
}

export async function unregister(db: Db, userId: string, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const t = await lockTournament(tx, id);
    if (t.status !== "upcoming" && t.status !== "waiting") throw new PlayError("The tournament has started.", 409);
    await tx.delete(tournamentPlayer).where(and(eq(tournamentPlayer.tournamentId, id), eq(tournamentPlayer.userId, userId), isNull(tournamentPlayer.removedAt)));
  });
  await advance(db, id);
  playChanged();
}

async function myEntry(db: Conn, id: string, userId: string): Promise<TP> {
  const [p] = await db.select().from(tournamentPlayer).where(and(eq(tournamentPlayer.tournamentId, id), eq(tournamentPlayer.userId, userId), isNull(tournamentPlayer.removedAt)));
  if (!p) throw new PlayError("You aren't registered.", 404);
  return p;
}

export async function checkIn(db: Db, userId: string, id: string, now = Date.now()): Promise<void> {
  const t = await mustGet(db, id);
  if (t.status !== "upcoming" && t.status !== "waiting") throw new PlayError("Check-in has closed.", 409);
  if (!checkInOpen(t, now)) throw new PlayError("Check-in opens 30 minutes before the start.", 409);
  const p = await myEntry(db, id, userId);
  if (!p.checkedInAt) await db.update(tournamentPlayer).set({ checkedInAt: new Date(now) }).where(eq(tournamentPlayer.id, p.id));
  await advance(db, id, now);
  playChanged();
}

/** A checked-in player votes to start without the missing players. */
export async function voteToStart(db: Db, userId: string, id: string, now = Date.now()): Promise<void> {
  const t = await mustGet(db, id);
  if (t.status !== "waiting") throw new PlayError("There is nothing to vote on.", 409);
  const p = await myEntry(db, id, userId);
  if (!p.checkedInAt) throw new PlayError("Check in first.", 409);
  if (!p.votedAt) await db.update(tournamentPlayer).set({ votedAt: new Date(now) }).where(eq(tournamentPlayer.id, p.id));
  await advance(db, id, now);
  playChanged();
}

/** Swiss: a player drops; they aren't paired again. */
export async function drop(db: Db, userId: string, id: string): Promise<void> {
  const t = await mustGet(db, id);
  if (t.status !== "running" || t.structure !== "swiss") throw new PlayError("You can drop between the rounds of a running Swiss tournament.", 409);
  const p = await myEntry(db, id, userId);
  if (!p.droppedAt) await db.update(tournamentPlayer).set({ droppedAt: new Date() }).where(eq(tournamentPlayer.id, p.id));
  playChanged();
}

// ── The state of a tournament ────────────────────────────────────────────

interface MatchInfo {
  id: string;
  round: number;
  table: number;
  status: string;
  endReason: string | null;
  bestOf: number;
  finishedAt: Date | null;
  /** Players who lost without ever playing (no-shows). */
  noShows: string[];
}

interface State {
  players: TP[];
  rounds: (typeof tournamentRound.$inferSelect)[];
  pairings: P.Pairing[];
  matches: MatchInfo[];
}

/** A match whose result is in: finished, or ended with no result because nobody played (both lose). */
const isDone = (m: { status: string; endReason: string | null }) => m.status === "finished" || (m.status === "aborted" && m.endReason === "abandoned");

async function loadState(db: Conn, id: string): Promise<State> {
  const players = await db.select().from(tournamentPlayer).where(eq(tournamentPlayer.tournamentId, id)).orderBy(asc(tournamentPlayer.seed), asc(tournamentPlayer.id));
  const rounds = await db.select().from(tournamentRound).where(eq(tournamentRound.tournamentId, id)).orderBy(asc(tournamentRound.roundNo));
  const ms = await db.select().from(match).where(eq(match.tournamentId, id));
  const ids = ms.map((m) => m.id);
  const seats = ids.length ? await db.select().from(matchPlayer).where(inArray(matchPlayer.matchId, ids)) : [];
  const games = ids.length ? await db.select({ matchId: matchGame.matchId, reason: matchGame.reason }).from(matchGame).where(inArray(matchGame.matchId, ids)) : [];
  const pairings: P.Pairing[] = [];
  const matches: MatchInfo[] = [];
  const botKeys = new Map(players.filter((p) => p.bot).map((p) => [p.name, keyOf(p)!]));
  const keyOfSeat = (s: { userId: string | null; name: string }) => s.userId ?? botKeys.get(s.name) ?? null;
  for (const m of ms) {
    const s1 = seats.find((s) => s.matchId === m.id && s.seat === 1);
    const s2 = seats.find((s) => s.matchId === m.id && s.seat === 2);
    const k1 = s1 && keyOfSeat(s1), k2 = s2 && keyOfSeat(s2);
    if (!s1 || !s2 || !k1 || !k2) continue;
    const winner = m.status === "finished" && m.winnerSeat ? (m.winnerSeat === 1 ? k1 : k2) : null;
    const reasons = games.filter((g) => g.matchId === m.id).map((g) => g.reason);
    const noShows = m.endReason === "abandoned" ? [k1, k2]
      : m.endReason === "disconnect" && winner && reasons.every((r) => r === "disconnect") ? [winner === k1 ? k2 : k1] : [];
    pairings.push({ round: m.roundNo!, table: m.tableNo!, a: k1, b: k2, winner, done: isDone(m), gamesA: s1.gamesWon, gamesB: s2.gamesWon });
    matches.push({ id: m.id, round: m.roundNo!, table: m.tableNo!, status: m.status, endReason: m.endReason, bestOf: m.bestOf, finishedAt: m.finishedAt, noShows });
  }
  for (const r of rounds) for (const b of r.byes) pairings.push({ round: r.roundNo, table: b.table, a: b.userId, b: null, winner: b.userId, done: true, gamesA: 0, gamesB: 0 });
  pairings.sort((x, y) => x.round - y.round || x.table - y.table);
  return { players, rounds, pairings, matches };
}

/** The players who started, in seed order. */
const seededKeys = (st: State) => st.players.filter((p) => p.seed !== null && keyOf(p)).sort((a, b) => a.seed! - b.seed!).map((p) => keyOf(p)!);
const removedKeys = (st: State) => new Set(st.players.filter((p) => p.removedAt && keyOf(p)).map((p) => keyOf(p)!));
const droppedKeys = (st: State) => new Set(st.players.filter((p) => (p.droppedAt || p.removedAt) && keyOf(p)).map((p) => keyOf(p)!));
const roundPairings = (st: State, stage: string) => {
  const rounds = st.rounds.filter((r) => r.stage === stage).map((r) => r.roundNo);
  return rounds.map((n) => st.pairings.filter((p) => p.round === n));
};
const byRound = (st: State) => st.rounds.map((r) => st.pairings.filter((p) => p.round === r.roundNo));
const cutSize = (topCut: number, n: number) => (topCut === 8 && n >= 8 ? 8 : topCut >= 4 && n >= 4 ? 4 : 0);

// ── Moving tournaments along ─────────────────────────────────────────────

const g = globalThis as unknown as { tournamentTicking?: boolean };

/** Creates weekly tournaments, starts tournaments, pairs rounds and finishes tournaments that are due. */
export async function tournamentTick(db: Db, now = Date.now()): Promise<void> {
  if (g.tournamentTicking || maintenance()) return; // no new rounds while a card update pauses new games
  g.tournamentTicking = true;
  try {
    await ensureOwnerAdmin(db).catch((e) => console.error("owner admin", e));
    if (await createWeekly(db, now)) playChanged();
    const live = await db.select({ id: tournament.id }).from(tournament).where(inArray(tournament.status, LIVE));
    for (const t of live) await advance(db, t.id, now).catch((e) => console.error("tournament", t.id, e));
  } finally {
    g.tournamentTicking = false;
  }
}

/** Does whatever is due for one tournament. New matches go to the game server after the transaction. */
export async function advance(db: Db, id: string, now = Date.now(), rng: P.Rng = Math.random): Promise<void> {
  const created: string[] = [];
  const changed = await db.transaction(async (tx) => {
    const [t] = await tx.select().from(tournament).where(eq(tournament.id, id)).for("update");
    if (!t) return false;
    if (t.status === "upcoming" || t.status === "waiting") return maybeStart(tx, t, now, created, rng);
    if (t.status === "running") return maybeNextRound(tx, t, now, created, rng);
    return false;
  });
  for (const m of created) await sendMatch(db, m);
  if (changed) playChanged();
}

async function maybeStart(tx: Tx, t: T, now: number, created: string[], rng: P.Rng): Promise<boolean> {
  if (now < t.startsAt.getTime()) return false;
  const players = await tx.select().from(tournamentPlayer).where(and(eq(tournamentPlayer.tournamentId, t.id), isNull(tournamentPlayer.removedAt)));
  const checked = players.filter((p) => p.checkedInAt);
  const missing = players.filter((p) => !p.checkedInAt);
  const since = now - t.startsAt.getTime();
  const votes = checked.filter((p) => p.votedAt).length;
  let go = missing.length === 0;
  if (!go && (since >= REMOVE_MISSING_MS || (since >= VOTE_AFTER_MS && checked.length > 0 && votes * 3 >= checked.length * 2))) {
    await tx.update(tournamentPlayer).set({ removedAt: new Date(now) }).where(inArray(tournamentPlayer.id, missing.map((p) => p.id)));
    go = true;
  }
  if (!go) {
    if (t.status === "waiting") return false;
    await tx.update(tournament).set({ status: "waiting" }).where(eq(tournament.id, t.id));
    return true;
  }
  // TumbleBots join the players who checked in: at least the organiser's minimum, and enough to make the field the size asked for
  const botCount = checked.length ? botsNeeded(checked.length, t.botMin, t.botFill) : 0;
  if (checked.length < 1 || checked.length + botCount < MIN_PLAYERS) {
    await tx.update(tournament).set({ status: "cancelled", cancelReason: `Fewer than ${MIN_PLAYERS} players checked in.`, finishedAt: new Date(now) }).where(eq(tournament.id, t.id));
    return true;
  }
  const botDecks = botCount ? await botChoiceDecks(tx, t.format) : [];
  if (botCount && !botDecks.length) {
    await tx.update(tournament).set({ status: "cancelled", cancelReason: "TumbleBot has no decks to choose from yet.", finishedAt: new Date(now) }).where(eq(tournament.id, t.id));
    return true;
  }
  // Random seeding, or by shown rating (highest first), with unrated players last and ties in random order
  let seeded = P.shuffle(checked, rng);
  if (t.seeding === "rating") {
    const shown = await ratingsFor(tx, checked.map((p) => p.userId!), t.format);
    const of = (p: (typeof checked)[number]) => shown.get(p.userId!) ?? -Infinity;
    seeded = seeded.map((p, i) => ({ p, i })).sort((a, b) => (of(a.p) === of(b.p) ? 0 : of(b.p) - of(a.p)) || a.i - b.i).map((x) => x.p);
  }
  for (const [i, p] of seeded.entries()) await tx.update(tournamentPlayer).set({ seed: i + 1 }).where(eq(tournamentPlayer.id, p.id));
  // Every TumbleBot is seeded below every human. Each TumbleBot draws its decklist from the choice list with a chance proportional to that deck's rating.
  const dealt = await pickBotDecks(tx, botDecks, botCount, rng);
  const botRows: TP[] = [];
  for (let i = 0; i < botCount; i++) {
    const d = dealt[i]!;
    const [row] = await tx.insert(tournamentPlayer).values({
      tournamentId: t.id, userId: null, name: botCount === 1 ? "TumbleBot" : `TumbleBot ${i + 1}`, bot: true, deckId: d.id, deckVersionId: d.versionId,
      checkedInAt: new Date(now), seed: seeded.length + i + 1,
    }).returning();
    botRows.push(row!);
  }
  // The tournament begins: every human player's deck is locked and published, and the matches are played with the public lists
  await publishTournamentDecks(tx, t.id, seeded.map((p) => p.id));
  const everyone = [...seeded, ...botRows];
  const structure = t.kind === "weekly" && everyone.length === 3 ? "round_robin" : t.structure;
  await tx.update(tournament).set({ status: "running", structure, startedAt: new Date(now) }).where(eq(tournament.id, t.id));
  const keys = everyone.map((p) => keyOf(p)!);
  const first = structure === "single_elim" ? { stage: "bracket", pairs: P.bracketRound1(keys) }
    : structure === "double_elim" ? { stage: "double", pairs: P.bracketRound1(keys) }
    : structure === "round_robin" ? { stage: "round_robin", pairs: roundRobinRound(keys, 0, new Set()) }
    : { stage: "swiss", pairs: P.swissPair(P.swissStandings(keys, []).sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key)), [], true, rng) };
  await pairRound(tx, { ...t, structure }, 1, first.stage, first.pairs, created);
  return true;
}

function roundRobinRound(keys: readonly string[], index: number, out: ReadonlySet<string>): P.NewPairing[] {
  const [i, j] = P.ROUND_ROBIN[index]!;
  const a = keys[i]!, b = keys[j]!;
  return out.has(a) || out.has(b) ? [] : [{ table: 1, a, b }];
}

type Plan = { finished: true } | { finished: false; stage: string; pairs: P.NewPairing[] };

function nextPlan(t: T, st: State, rng: P.Rng): Plan {
  const keys = seededKeys(st);
  const r = st.rounds.length;
  const removed = removedKeys(st);
  const done: Plan = { finished: true };
  if (t.structure === "single_elim") {
    if (r >= P.bracketRounds(keys.length)) return done;
    const tables = P.bracketSize(keys.length) / 2 ** (r - 1) / 2;
    return { finished: false, stage: "bracket", pairs: P.bracketNext(st.pairings.filter((p) => p.round === r), tables, removed) };
  }
  if (t.structure === "double_elim") {
    if (r >= P.doubleRounds(keys.length)) return done;
    return { finished: false, stage: "double", pairs: P.doubleNext(byRound(st), keys.length, r + 1, removed) };
  }
  if (t.structure === "round_robin") {
    if (r >= P.ROUND_ROBIN.length) return done;
    return { finished: false, stage: "round_robin", pairs: roundRobinRound(keys, r, removed) };
  }
  // Swiss, then the top cut
  const swiss = roundPairings(st, "swiss").flat();
  const dropped = droppedKeys(st);
  const rows = P.swissStandings(keys, swiss, dropped);
  const active = rows.filter((x) => !x.dropped);
  const swissDone = st.rounds.filter((x) => x.stage === "swiss").length;
  if (swissDone < (t.swissRounds ?? swissRoundsFor(keys.length)) && active.length >= 2) {
    return { finished: false, stage: "swiss", pairs: P.swissPair(active, swiss, false, rng) };
  }
  const cut = cutSize(t.topCut, active.length);
  if (!cut) return done;
  const cutRounds = roundPairings(st, "cut");
  if (!cutRounds.length) return { finished: false, stage: "cut", pairs: P.bracketRound1(active.slice(0, cut).map((x) => x.key)) };
  if (cutRounds.length >= Math.log2(cut)) return done;
  return { finished: false, stage: "cut", pairs: P.bracketNext(cutRounds.at(-1)!, cut / 2 ** cutRounds.length, removed) };
}

async function maybeNextRound(tx: Tx, t: T, now: number, created: string[], rng: P.Rng): Promise<boolean> {
  const st = await loadState(tx, t.id);
  const r = st.rounds.length;
  const current = st.matches.filter((m) => m.round === r);
  if (current.some((m) => !isDone(m))) return false;
  // Swiss: a player who lost without ever playing is dropped
  const noShows = t.structure === "swiss" ? current.flatMap((m) => m.noShows) : [];
  if (noShows.length) {
    await tx.update(tournamentPlayer).set({ droppedAt: new Date(now) })
      .where(and(eq(tournamentPlayer.tournamentId, t.id), inArray(tournamentPlayer.userId, noShows), isNull(tournamentPlayer.droppedAt)));
    for (const p of st.players) if (p.userId && noShows.includes(p.userId)) p.droppedAt ??= new Date(now);
  }
  const plan = nextPlan(t, st, rng);
  if (plan.finished) {
    await finish(tx, t, st, now);
    return true;
  }
  const lastEnd = Math.max(st.rounds.at(-1)!.createdAt.getTime(), ...current.map((m) => m.finishedAt?.getTime() ?? 0));
  if (now < lastEnd + NEXT_ROUND_MS) return noShows.length > 0;
  await pairRound(tx, t, r + 1, plan.stage, plan.pairs, created);
  return true;
}

async function pairRound(tx: Tx, t: T, roundNo: number, stage: string, pairs: P.NewPairing[], created: string[]) {
  await tx.insert(tournamentRound).values({ tournamentId: t.id, roundNo, stage, byes: pairs.filter((p) => !p.b).map((p) => ({ table: p.table, userId: p.a })) });
  const players = await tx.select({ id: tournamentPlayer.id, userId: tournamentPlayer.userId, bot: tournamentPlayer.bot, name: tournamentPlayer.name, deckId: tournamentPlayer.deckId, versionId: tournamentPlayer.deckVersionId, entries: deckVersion.entries })
    .from(tournamentPlayer).innerJoin(deckVersion, eq(deckVersion.id, tournamentPlayer.deckVersionId)).where(eq(tournamentPlayer.tournamentId, t.id));
  const seat = (key: string): Seat => {
    const p = players.find((x) => keyOf(x) === key)!;
    return { userId: p.userId, botName: p.bot ? p.name : undefined, deck: { deckId: p.deckId!, versionId: p.versionId!, entries: p.entries } };
  };
  for (const p of pairs) {
    if (!p.b) continue;
    const seats = [seat(p.a), seat(p.b)];
    if (p.grandFinal) seats[0]!.wins = 1;
    const bots = seats.filter((s) => !s.userId).length;
    // Matches with a TumbleBot are never rated. Two TumbleBots play each other on the game server like anyone else.
    created.push(await recordMatch(tx, {
      format: t.format, bestOf: p.grandFinal ? GRAND_FINAL_BEST_OF : TOURNAMENT_BEST_OF, clock: p.grandFinal ? GRAND_FINAL_CLOCK : TOURNAMENT_CLOCK, source: "tournament", rated: bots === 0, tournament: { id: t.id, round: roundNo, table: p.table },
    }, seats));
  }
}

/** Places of everyone who started. */
function places(t: T, st: State): Map<string, [number, number]> {
  const keys = seededKeys(st);
  if (t.structure === "single_elim") return P.bracketPlaces(byRound(st));
  if (t.structure === "double_elim") return P.doublePlaces(byRound(st));
  if (t.structure === "round_robin") return P.roundRobinPlaces(keys, st.pairings);
  const rows = P.swissStandings(keys, roundPairings(st, "swiss").flat(), droppedKeys(st));
  const cutRounds = roundPairings(st, "cut");
  if (!cutRounds.length) return P.standingPlaces(rows);
  const inCut = new Set(cutRounds[0]!.flatMap((p) => (p.b ? [p.a, p.b] : [p.a])));
  const out = P.bracketPlaces(cutRounds);
  for (const [k, v] of P.standingPlaces(rows.filter((x) => !inCut.has(x.key)), inCut.size)) out.set(k, v);
  return out;
}

async function finish(tx: Tx, t: T, st: State, now: number) {
  const keys = seededKeys(st);
  const placed = places(t, st);
  // For stars, all the TumbleBots together count as half an entrant
  const humans = st.players.filter((p) => p.userId && p.seed !== null).length;
  const entrants = humans + (st.players.some((p) => p.bot) ? 0.5 : 0);
  for (const p of st.players) {
    const key = keyOf(p);
    if (!key || p.seed === null) continue;
    const [lo, hi] = placed.get(key) ?? [keys.length, keys.length];
    const stars = p.bot ? null : P.starsFor(entrants, lo, hi, P.matchWinsOf(key, st.pairings));
    await tx.update(tournamentPlayer).set({ placeLow: lo, placeHigh: hi, stars }).where(eq(tournamentPlayer.id, p.id));
  }
  await tx.update(tournament).set({ status: "finished", finishedAt: t.finishedAt ?? new Date(now) }).where(eq(tournament.id, t.id));
  // Decks were published at the start (a tournament that was already running then gets them here); the stars go on those lists.
  if (t.status !== "finished") await publishTournamentDecks(tx, t.id, st.players.filter((p) => p.userId && p.seed !== null).map((p) => p.id));
  const after = await tx.select({ deckId: tournamentPlayer.deckId }).from(tournamentPlayer).where(and(eq(tournamentPlayer.tournamentId, t.id), eq(tournamentPlayer.bot, false)));
  await updateDeckStars(tx, after.map((p) => p.deckId).filter((d): d is string => Boolean(d)));
}

/** A deck's stars: the most any finished tournament gave it (an organiser's stars replace the computed). Old decklists keep theirs, and a league list never drops below its run's. */
async function updateDeckStars(db: Conn, deckIds: string[]) {
  for (const id of new Set(deckIds)) {
    await db.execute(sql`
      update deck set stars = case when legacy_id is null and coalesce(event_key, '') not like 'league:%' then s.best else greatest(deck.stars, s.best) end
      from (select coalesce(max(coalesce(tp.stars_override, tp.stars)), 0) as best from tournament_player tp
            join tournament t on t.id = tp.tournament_id where tp.deck_id = ${id} and not tp.bot and t.status = 'finished' and t.kind <> 'legacy') s
      where deck.id = ${id}`);
  }
}

// ── Views ────────────────────────────────────────────────────────────────

export interface TournamentStrip {
  id: string;
  name: string;
  startsAt: string;
  status: string;
  structure: string;
  players: number;
  me: null | { registered: boolean; checkedIn: boolean; voted: boolean; matchId: string | null };
}

/** Upcoming and running tournaments for the play menu and the notices on every page. */
export async function tournamentStrip(db: Conn, viewerId: string | null): Promise<TournamentStrip[]> {
  const count = sql<number>`(select count(*)::int from tournament_player tp where tp.tournament_id = "tournament"."id" and tp.removed_at is null)`;
  const rows = await db.select({ t: tournament, players: count }).from(tournament).where(inArray(tournament.status, LIVE)).orderBy(asc(tournament.startsAt)).limit(12);
  if (!rows.length) return [];
  const mine = viewerId ? await db.select().from(tournamentPlayer)
    .where(and(eq(tournamentPlayer.userId, viewerId), isNull(tournamentPlayer.removedAt), inArray(tournamentPlayer.tournamentId, rows.map((r) => r.t.id)))) : [];
  const myMatches = viewerId ? await db.select({ id: match.id, tid: match.tournamentId }).from(matchPlayer).innerJoin(match, eq(match.id, matchPlayer.matchId))
    .where(and(eq(matchPlayer.userId, viewerId), inArray(match.status, ACTIVE_MATCH), isNotNull(match.tournamentId))) : [];
  return rows.map(({ t, players }) => {
    const p = mine.find((x) => x.tournamentId === t.id);
    return {
      id: t.id, name: t.name, startsAt: t.startsAt.toISOString(), status: t.status, structure: t.structure, players,
      me: viewerId ? { registered: Boolean(p), checkedIn: Boolean(p?.checkedInAt), voted: Boolean(p?.votedAt), matchId: myMatches.find((m) => m.tid === t.id)?.id ?? null } : null,
    };
  });
}

export interface ScheduleRow {
  id: string;
  kind: string;
  name: string;
  startsAt: Date;
  status: string;
  structure: string;
  players: number;
  winner: string | null;
  /** The winner's profile; null for a TumbleBot or an old name with no account. */
  winnerUsername: string | null;
  /** The winner's deck and its stars from this tournament; null when unknown. */
  winnerDeckId: string | null;
  winnerDeckName: string | null;
  winnerStars: number | null;
}

/** Every tournament for the schedule: upcoming and running first, then the past ones, newest first. */
export async function schedule(db: Db): Promise<{ live: ScheduleRow[]; past: ScheduleRow[] }> {
  const count = sql<number>`(select count(*)::int from tournament_player tp where tp.tournament_id = "tournament"."id" and tp.removed_at is null)`;
  const rows = await db.select({ id: tournament.id, kind: tournament.kind, name: tournament.name, startsAt: tournament.startsAt, status: tournament.status, structure: tournament.structure, players: count })
    .from(tournament).orderBy(desc(tournament.startsAt));
  const winners = await db.select({ id: tournamentPlayer.id, tournamentId: tournamentPlayer.tournamentId, name: tournamentPlayer.name, username: user.username, deckId: tournamentPlayer.deckId, deckName: deck.name, stars: sql<number | null>`coalesce(${tournamentPlayer.starsOverride}, ${tournamentPlayer.stars})` })
    .from(tournamentPlayer).leftJoin(user, eq(user.id, tournamentPlayer.userId)).leftJoin(deck, eq(deck.id, tournamentPlayer.deckId))
    .where(and(eq(tournamentPlayer.placeLow, 1), eq(tournamentPlayer.placeHigh, 1)));
  const oldNames = await legacyUsernames(db, inArray(tournamentPlayer.id, winners.filter((w) => !w.username).map((w) => w.id)));
  const won = new Map(winners.map((w) => [w.tournamentId, w]));
  const all: ScheduleRow[] = rows.map((r) => {
    const w = won.get(r.id);
    return { ...r, winner: w?.name ?? null, winnerUsername: w ? w.username ?? oldNames.get(w.id) ?? null : null, winnerDeckId: w?.deckId ?? null, winnerDeckName: w?.deckName ?? null, winnerStars: w?.stars ?? null };
  });
  return { live: all.filter((r) => LIVE.includes(r.status)).reverse(), past: all.filter((r) => !LIVE.includes(r.status)) };
}

export interface PlayerView {
  id: number;
  userId: string | null;
  name: string;
  username: string | null;
  deck: { id: string; name: string } | null;
  checkedIn: boolean;
  voted: boolean;
  removed: boolean;
  dropped: boolean;
  seed: number | null;
  placeLow: number | null;
  placeHigh: number | null;
  stars: number | null;
}

export interface PairingView {
  table: number;
  a: string;
  b: string | null;
  matchId: string | null;
  status: string;
  winner: string | null;
  gamesA: number;
  gamesB: number;
  /** Couldn't start on the game server: an organiser must enter a result. */
  stuck: boolean;
  noResult: boolean;
  /** Games needed to take the match is more than half of this. */
  bestOf: number;
}

export interface TournamentView {
  t: T;
  organiser: boolean;
  players: PlayerView[];
  rounds: { roundNo: number; stage: string; pairings: PairingView[] }[];
  /** Swiss standings. */
  standings: (P.Standing & { name: string })[] | null;
  /** Rounds a bracket (or a top cut) has in all; for double elimination, the Grand Final's round. */
  bracketRounds: number;
  me: null | {
    registered: boolean; checkedIn: boolean; voted: boolean; dropped: boolean; removed: boolean; deckId: string | null; matchId: string | null;
    canRegister: boolean; canChangeDeck: boolean; canCheckIn: boolean; canVote: boolean; canDrop: boolean;
  };
}

/**
 * Usernames for the players of old-site tournaments, by tournament player ID. Their rows name the old account but mostly
 * not the new one. The account whose old Discord name or username is the player's name comes first: the import gave some
 * tied places the other player's old account.
 */
async function legacyUsernames(db: Db, players: SQL): Promise<Map<number, string>> {
  const norm = (s: string) => s.trim().toLowerCase();
  const old = await db.select({ id: legacyUser.id, oldName: legacyUser.username, data: legacyUser.data, username: user.username })
    .from(legacyUser).innerJoin(user, eq(user.id, legacyUser.claimedBy));
  const rows = await db.select({ id: tournamentPlayer.id, name: tournamentPlayer.name, legacyUserId: tournamentPlayer.legacyUserId })
    .from(tournamentPlayer).where(players);
  const found = new Map<number, string>();
  for (const p of rows) {
    const base = norm(p.name.replace(/#\d+$/, ""));
    const u = old.find((o) => norm((o.data as { discordName?: string } | null)?.discordName ?? "") === norm(p.name))
      ?? old.find((o) => norm(o.oldName) === base)
      ?? old.find((o) => o.id === p.legacyUserId);
    if (u?.username) found.set(p.id, u.username);
  }
  return found;
}

export async function tournamentView(db: Db, id: string, viewerId: string | null, now = Date.now()): Promise<TournamentView | null> {
  const [t] = await db.select().from(tournament).where(eq(tournament.id, id));
  if (!t) return null;
  const st = await loadState(db, id);
  const extra = await db.select({ id: tournamentPlayer.id, username: user.username, deckName: deck.name, legacyName: legacyUser.username })
    .from(tournamentPlayer).leftJoin(user, eq(user.id, tournamentPlayer.userId)).leftJoin(deck, eq(deck.id, tournamentPlayer.deckId))
    .leftJoin(legacyUser, eq(legacyUser.id, tournamentPlayer.legacyUserId))
    .where(eq(tournamentPlayer.tournamentId, id));
  const oldNames = t.kind === "legacy" ? await legacyUsernames(db, eq(tournamentPlayer.tournamentId, id)) : null;
  // Other players' decklists stay hidden until the tournament begins, when every deck in it is locked.
  const begun = t.status === "running" || t.status === "finished" || Boolean(t.startedAt);
  const players: PlayerView[] = st.players.map((p) => {
    const x = extra.find((e) => e.id === p.id);
    const showDeck = p.deckId && x?.deckName && (t.kind === "legacy" || (begun && p.seed !== null) || (viewerId !== null && p.userId === viewerId));
    return {
      id: p.id, userId: keyOf(p), name: p.name, username: x?.username ?? oldNames?.get(p.id) ?? null, deck: showDeck ? { id: p.deckId!, name: x.deckName! } : null,
      checkedIn: Boolean(p.checkedInAt), voted: Boolean(p.votedAt), removed: Boolean(p.removedAt), dropped: Boolean(p.droppedAt), seed: p.seed,
      placeLow: p.placeLow, placeHigh: p.placeHigh, stars: p.starsOverride ?? p.stars,
    };
  }).sort((a, b) => (a.placeLow ?? 999) - (b.placeLow ?? 999) || (a.seed ?? 999) - (b.seed ?? 999) || a.name.localeCompare(b.name));
  const rounds = st.rounds.map((r) => ({
    roundNo: r.roundNo, stage: r.stage,
    pairings: st.pairings.filter((p) => p.round === r.roundNo).map((p): PairingView => {
      const m = st.matches.find((x) => x.round === p.round && x.table === p.table && p.b);
      return {
        table: p.table, a: p.a, b: p.b, matchId: m?.id ?? null, status: m?.status ?? "bye", winner: p.winner, gamesA: p.gamesA, gamesB: p.gamesB,
        stuck: Boolean(m && m.status === "aborted" && m.endReason !== "abandoned"), noResult: Boolean(m && p.done && !p.winner), bestOf: m?.bestOf ?? TOURNAMENT_BEST_OF,
      };
    }),
  }));
  const keys = seededKeys(st);
  const nameOf = (k: string) => st.players.find((p) => keyOf(p) === k)?.name ?? "?";
  const standings = t.structure === "swiss" && keys.length
    ? P.swissStandings(keys, roundPairings(st, "swiss").flat(), droppedKeys(st)).map((r) => ({ ...r, name: nameOf(r.key) })) : null;
  const bracketRounds = t.structure === "single_elim" ? P.bracketRounds(keys.length) : t.structure === "double_elim" ? P.doubleRounds(keys.length) : t.structure === "swiss" ? Math.log2(Math.max(1, cutSize(t.topCut, keys.length))) : 0;

  let me: TournamentView["me"] = null;
  if (viewerId) {
    const p = st.players.find((x) => x.userId === viewerId);
    const open = t.status === "upcoming" || t.status === "waiting";
    const live = p && !p.removedAt;
    const myMatch = st.matches.find((m) => ACTIVE_MATCH.includes(m.status) && st.pairings.some((x) => x.round === m.round && x.table === m.table && (x.a === viewerId || x.b === viewerId)));
    me = {
      registered: Boolean(live), checkedIn: Boolean(p?.checkedInAt), voted: Boolean(p?.votedAt), dropped: Boolean(p?.droppedAt), removed: Boolean(p?.removedAt),
      deckId: p?.deckId ?? null, matchId: myMatch?.id ?? null,
      canRegister: !p && t.status === "upcoming" && now < t.startsAt.getTime() && t.kind !== "legacy",
      canChangeDeck: Boolean(live) && open,
      canCheckIn: Boolean(live) && open && !p?.checkedInAt && checkInOpen(t, now),
      canVote: Boolean(live) && t.status === "waiting" && Boolean(p?.checkedInAt) && !p?.votedAt,
      canDrop: Boolean(live) && t.status === "running" && t.structure === "swiss" && !p?.droppedAt,
    };
  }
  return { t, organiser: await isOrganiser(db, viewerId), players, rounds, standings, bracketRounds, me };
}

export interface PlacingRow {
  tournamentId: string;
  name: string;
  startsAt: Date;
  placeLow: number | null;
  placeHigh: number | null;
  stars: number | null;
  players: number;
  deckId: string | null;
}

/** A user's tournament placings, including old tournaments of the old-site account they claimed. */
export async function placings(db: Db, userId: string): Promise<PlacingRow[]> {
  const count = sql<number>`(select count(*)::int from tournament_player x where x.tournament_id = "tournament"."id" and x.place_low is not null)`;
  const claimed = db.select({ id: legacyUser.id }).from(legacyUser).where(eq(legacyUser.claimedBy, userId));
  return db.select({
    tournamentId: tournament.id, name: tournament.name, startsAt: tournament.startsAt, placeLow: tournamentPlayer.placeLow, placeHigh: tournamentPlayer.placeHigh,
    stars: sql<number | null>`coalesce(${tournamentPlayer.starsOverride}, ${tournamentPlayer.stars})`, players: count, deckId: tournamentPlayer.deckId,
  }).from(tournamentPlayer).innerJoin(tournament, eq(tournament.id, tournamentPlayer.tournamentId))
    .where(and(eq(tournament.status, "finished"), or(eq(tournamentPlayer.userId, userId), inArray(tournamentPlayer.legacyUserId, claimed))))
    .orderBy(desc(tournament.startsAt));
}
