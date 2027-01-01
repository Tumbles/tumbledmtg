import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, lt, ne, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { deck, deckVersion, leagueRun, match, matchGame, matchPlayer, queueEntry, user } from "@/db/schema";
import { publishRunDeck } from "./decks";
import { maintenance } from "./maintenance";
import { meetingsOf, pairWaiting } from "./league-pairing";
import { assertFree, displayName, PlayError, recordMatch, sendMatch, usableDeck, type Seat, type Tx } from "./play";
import { playChanged } from "./play-bus";
import { LEAGUE_RUN_MATCHES, LEAGUE_TZ, MATCH_STALE_MS, QUEUES } from "./play-config";

type Conn = Db | Tx;
const LEAGUE_QUEUE = QUEUES.find((q) => q.source === "league")!;
const ACTIVE = ["starting", "playing"];
const newId = () => randomBytes(9).toString("base64url");

/** The league a moment belongs to: "yyyy-mm" in Pacific time. */
export function leagueMonth(now = Date.now()): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: LEAGUE_TZ, year: "numeric", month: "2-digit" }).formatToParts(now);
  return `${p.find((x) => x.type === "year")!.value}-${p.find((x) => x.type === "month")!.value}`;
}

export const monthLabel = (month: string) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
export const isMonth = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const isTrophy = (r: { wins: number; losses: number }) => r.wins >= LEAGUE_RUN_MATCHES && r.losses === 0;

// ── Runs ─────────────────────────────────────────────────────────────────

type Run = typeof leagueRun.$inferSelect;

export async function activeRun(db: Conn, userId: string): Promise<Run | null> {
  const [r] = await db.select().from(leagueRun).where(and(eq(leagueRun.userId, userId), eq(leagueRun.status, "active")));
  return r ?? null;
}

/** Does the run have a match that is starting or playing? */
async function inMatch(db: Conn, runId: string): Promise<boolean> {
  const [r] = await db.select({ id: match.id }).from(matchPlayer).innerJoin(match, eq(match.id, matchPlayer.matchId))
    .where(and(eq(matchPlayer.leagueRunId, runId), inArray(match.status, ACTIVE), gt(match.createdAt, new Date(Date.now() - MATCH_STALE_MS)))).limit(1);
  return Boolean(r);
}

/** Has any game of the run been played? */
async function playedAGame(db: Conn, runId: string): Promise<boolean> {
  const [r] = await db.select({ n: matchGame.gameNo }).from(matchPlayer).innerJoin(matchGame, eq(matchGame.matchId, matchPlayer.matchId)).where(eq(matchPlayer.leagueRunId, runId)).limit(1);
  return Boolean(r);
}

/** Ends a run: a run with no games played is deleted (it isn't listed and its deck isn't published); otherwise its deck is published. */
async function endRun(tx: Tx, run: Run, reason: "complete" | "month_end" | "retired", now: number): Promise<void> {
  await tx.delete(queueEntry).where(eq(queueEntry.leagueRunId, run.id));
  if (run.wins + run.losses === 0 && !(await playedAGame(tx, run.id))) await tx.delete(leagueRun).where(eq(leagueRun.id, run.id));
  else {
    await tx.update(leagueRun).set({ status: "ended", endReason: reason, endedAt: new Date(now) }).where(eq(leagueRun.id, run.id));
    await publishRunDeck(tx, run.id);
  }
}

/** Starts a run with a deck (its current version, locked for the run) and joins the league queue. Returns the match ID if one started. */
export async function startRun(db: Db, userId: string, deckId: string, now = Date.now()): Promise<string | null> {
  await assertFree(db, userId);
  if (await activeRun(db, userId)) throw new PlayError("You already have a run in progress.", 409);
  const d = await usableDeck(db, userId, deckId, LEAGUE_QUEUE.format, true);
  try {
    await db.insert(leagueRun).values({ id: newId(), userId, month: leagueMonth(now), format: LEAGUE_QUEUE.format, deckId: d.deckId, deckVersionId: d.versionId, status: "active", startedAt: new Date(now) });
  } catch (e) {
    if ((e as { code?: string }).code === "23505" || (e as { cause?: { code?: string } }).cause?.code === "23505") throw new PlayError("You already have a run in progress.", 409);
    throw e;
  }
  return joinLeagueQueue(db, userId, now);
}

/** The player retires their run, which ends it. Not while a match is in progress. */
export async function retireRun(db: Db, userId: string, now = Date.now()): Promise<void> {
  await db.transaction(async (tx) => {
    const [run] = await tx.select().from(leagueRun).where(and(eq(leagueRun.userId, userId), eq(leagueRun.status, "active"))).for("update");
    if (!run) throw new PlayError("You have no run in progress.", 404);
    if (await inMatch(tx, run.id)) throw new PlayError("Finish your current match first.", 409);
    await endRun(tx, run, "retired", now);
  });
  playChanged();
}

// ── The queue ────────────────────────────────────────────────────────────

/** Joins the league queue with the run in progress. Returns the match ID if a match started. */
export async function joinLeagueQueue(db: Db, userId: string, now = Date.now()): Promise<string | null> {
  await closeDueRuns(db, now);
  const run = await activeRun(db, userId);
  if (!run) throw new PlayError("Start a run to play league games.", 409);
  await assertFree(db, userId);
  const created = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"queue:" + LEAGUE_QUEUE.id}))`);
    await tx.delete(queueEntry).where(eq(queueEntry.userId, userId));
    await tx.insert(queueEntry).values({ userId, queue: LEAGUE_QUEUE.id, deckId: run.deckId, deckVersionId: run.deckVersionId, leagueRunId: run.id, joinedAt: new Date(now) });
    return pairQueue(tx, now);
  });
  for (const id of created.ids) await sendMatch(db, id);
  playChanged();
  return created.byUser.get(userId) ?? null;
}

/** Pairs the runs waiting in the league queue. Call `sendMatch` for each returned match after the transaction. */
async function pairQueue(tx: Tx, now: number): Promise<{ ids: string[]; byUser: Map<string, string> }> {
  const entries = await tx.select({ e: queueEntry, month: leagueRun.month }).from(queueEntry)
    .innerJoin(leagueRun, eq(leagueRun.id, queueEntry.leagueRunId)).where(eq(queueEntry.queue, LEAGUE_QUEUE.id));
  const out = { ids: [] as string[], byUser: new Map<string, string>() };
  if (entries.length < 2) return out;
  const months = [...new Set(entries.map((x) => x.month))];
  const played = await tx
    .select({ matchId: matchPlayer.matchId, runId: matchPlayer.leagueRunId, userId: matchPlayer.userId })
    .from(matchPlayer)
    .innerJoin(match, eq(match.id, matchPlayer.matchId))
    .innerJoin(leagueRun, eq(leagueRun.id, matchPlayer.leagueRunId))
    .where(and(eq(match.source, "league"), ne(match.status, "aborted"), inArray(leagueRun.month, months)));
  const byMatch = new Map<string, { runId: string; userId: string }[]>();
  for (const p of played) if (p.runId && p.userId) byMatch.set(p.matchId, [...(byMatch.get(p.matchId) ?? []), { runId: p.runId, userId: p.userId }]);
  const history = meetingsOf([...byMatch.values()].filter((x) => x.length === 2).map((x) => [x[0]!, x[1]!]));
  const pairs = pairWaiting(entries.map((x) => ({ runId: x.e.leagueRunId!, userId: x.e.userId, since: x.e.joinedAt.getTime() })), history, now);
  for (const [a, b] of pairs) {
    const seat = (id: string): Seat => {
      const e = entries.find((x) => x.e.leagueRunId === id)!.e;
      return { userId: e.userId, deck: { deckId: e.deckId, versionId: e.deckVersionId, entries: [] }, runId: id };
    };
    const id = await recordMatch(tx, { format: LEAGUE_QUEUE.format, bestOf: LEAGUE_QUEUE.bestOf, clock: LEAGUE_QUEUE.clock, source: "league", rated: false, queue: LEAGUE_QUEUE.id }, [seat(a.runId), seat(b.runId)]);
    out.ids.push(id);
    out.byUser.set(a.userId, id);
    out.byUser.set(b.userId, id);
  }
  return out;
}

/** Closes the runs of past months (not those with a match in progress), then pairs the queue, which repeat matches wait on. */
export async function leagueTick(db: Db, now = Date.now()): Promise<void> {
  if (maintenance()) return;
  await closeDueRuns(db, now);
  const created = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"queue:" + LEAGUE_QUEUE.id}))`);
    return pairQueue(tx, now);
  });
  for (const id of created.ids) await sendMatch(db, id);
  if (created.ids.length) playChanged();
}

/** At the end of a month, every run in progress closes, except a run with a match in progress (it closes when that match ends). */
export async function closeDueRuns(db: Db, now = Date.now()): Promise<void> {
  const due = await db.select().from(leagueRun).where(and(eq(leagueRun.status, "active"), lt(leagueRun.month, leagueMonth(now))));
  let changed = false;
  for (const r of due) {
    await db.transaction(async (tx) => {
      const [run] = await tx.select().from(leagueRun).where(and(eq(leagueRun.id, r.id), eq(leagueRun.status, "active"))).for("update");
      if (!run || (await inMatch(tx, run.id))) return;
      await endRun(tx, run, "month_end", now);
      changed = true;
    });
  }
  if (changed) playChanged();
}

/** A league match has ended (inside the transaction that records it): wins and losses of both runs, and the end of runs. */
export async function afterLeagueMatch(tx: Tx, matchId: string, now = Date.now()): Promise<void> {
  const [m] = await tx.select({ status: match.status }).from(match).where(eq(match.id, matchId));
  const seats = await tx.select({ runId: matchPlayer.leagueRunId, result: matchPlayer.result }).from(matchPlayer).where(eq(matchPlayer.matchId, matchId));
  for (const s of seats) {
    if (!s.runId) continue;
    if (m?.status === "finished" && (s.result === "win" || s.result === "loss")) {
      await tx.update(leagueRun).set(s.result === "win" ? { wins: sql`${leagueRun.wins} + 1` } : { losses: sql`${leagueRun.losses} + 1` }).where(eq(leagueRun.id, s.runId));
    }
    const [run] = await tx.select().from(leagueRun).where(eq(leagueRun.id, s.runId)).for("update");
    if (!run || run.status !== "active") continue;
    if (run.wins + run.losses >= LEAGUE_RUN_MATCHES) await endRun(tx, run, "complete", now);
    else if (run.month < leagueMonth(now)) await endRun(tx, run, "month_end", now);
  }
}

// ── Standings and views ──────────────────────────────────────────────────

export interface RunRow {
  id: string;
  userId: string;
  name: string;
  username: string | null;
  deckId: string;
  deckName: string;
  versionNo: number;
  wins: number;
  losses: number;
  status: string;
  trophy: boolean;
  startedAt: Date;
}

export interface StandingRow {
  place: number;
  userId: string;
  name: string;
  username: string | null;
  points: number;
  runs: number;
  wins: number;
  losses: number;
  trophies: number;
}

/** A finished run's points by its match wins: 5 wins 5 points, 4 wins 3, 3 wins 2, otherwise none. */
export const runPoints = (wins: number) => (wins >= 5 ? 5 : wins === 4 ? 3 : wins === 3 ? 2 : 0);

/** The points of every finished run (a run in progress earns none yet); players with equal values share a place. `by` picks what the list is ordered by, with the other as the tie-break. */
export function standings(runs: readonly RunRow[], by: "points" | "trophies" = "points"): StandingRow[] {
  const byUser = new Map<string, StandingRow>();
  for (const r of runs) {
    const s = byUser.get(r.userId) ?? { place: 0, userId: r.userId, name: r.name, username: r.username, points: 0, runs: 0, wins: 0, losses: 0, trophies: 0 };
    s.runs++;
    s.wins += r.wins;
    s.losses += r.losses;
    if (r.trophy) s.trophies++;
    if (r.status === "ended") s.points += runPoints(r.wins);
    byUser.set(r.userId, s);
  }
  const key = (x: StandingRow) => (by === "trophies" ? [x.trophies, x.points] : [x.points, x.trophies]);
  const list = [...byUser.values()].sort((a, b) => key(b)[0]! - key(a)[0]! || key(b)[1]! - key(a)[1]! || a.name.localeCompare(b.name));
  return list.map((s) => ({ ...s, place: list.findIndex((x) => key(x)[0] === key(s)[0] && key(x)[1] === key(s)[1]) + 1 }));
}

async function loadRuns(db: Conn, where: ReturnType<typeof and>): Promise<RunRow[]> {
  const rows = await db
    .select({ r: leagueRun, name: displayName, username: user.username, deckName: deck.name, versionNo: deckVersion.versionNo })
    .from(leagueRun)
    .innerJoin(user, eq(user.id, leagueRun.userId))
    .innerJoin(deck, eq(deck.id, leagueRun.deckId))
    .innerJoin(deckVersion, eq(deckVersion.id, leagueRun.deckVersionId))
    .where(where)
    .orderBy(asc(leagueRun.startedAt));
  return rows.map(({ r, name, username, deckName, versionNo }) => ({
    id: r.id, userId: r.userId, name, username, deckId: r.deckId, deckName, versionNo, wins: r.wins, losses: r.losses, status: r.status,
    trophy: r.status === "ended" && isTrophy(r), startedAt: r.startedAt,
  }));
}

export interface LeagueView {
  month: string;
  current: boolean;
  standings: StandingRow[];
  /** Every run of the month. The deck is for the page to show only when `status` is ended. */
  runs: RunRow[];
}

export async function leagueView(db: Conn, month: string, now = Date.now(), by: "points" | "trophies" = "points"): Promise<LeagueView> {
  const runs = await loadRuns(db, eq(leagueRun.month, month));
  return { month, current: month === leagueMonth(now), standings: standings(runs, by), runs };
}

/** Months with runs, newest first, always including the current one. */
export async function leagueMonths(db: Conn, now = Date.now()): Promise<string[]> {
  const rows = await db.selectDistinct({ month: leagueRun.month }).from(leagueRun).orderBy(desc(leagueRun.month));
  return [...new Set([leagueMonth(now), ...rows.map((r) => r.month)])].sort().reverse();
}

/** A player's runs, newest first. */
export async function playerRuns(db: Conn, userId: string): Promise<(RunRow & { month: string })[]> {
  const rows = await loadRuns(db, eq(leagueRun.userId, userId));
  const months = new Map((await db.select({ id: leagueRun.id, month: leagueRun.month }).from(leagueRun).where(eq(leagueRun.userId, userId))).map((r) => [r.id, r.month]));
  return rows.map((r) => ({ ...r, month: months.get(r.id) ?? "" })).reverse();
}

export interface PlayerLeagueRow {
  month: string;
  place: number;
  points: number;
  runs: number;
  trophies: number;
}

/** Each month the player played: place, points, runs and trophies. */
export async function playerLeagues(db: Conn, userId: string): Promise<PlayerLeagueRow[]> {
  const mine = await db.selectDistinct({ month: leagueRun.month }).from(leagueRun).where(eq(leagueRun.userId, userId)).orderBy(desc(leagueRun.month));
  const out: PlayerLeagueRow[] = [];
  for (const { month } of mine) {
    const s = standings(await loadRuns(db, eq(leagueRun.month, month))).find((x) => x.userId === userId);
    if (s) out.push({ month, place: s.place, points: s.points, runs: s.runs, trophies: s.trophies });
  }
  return out;
}

/** The leagues in which a version of a deck went 5–0. */
export async function deckTrophies(db: Conn, deckId: string, versionNo: number): Promise<string[]> {
  const rows = await db.select({ month: leagueRun.month, wins: leagueRun.wins, losses: leagueRun.losses }).from(leagueRun)
    .innerJoin(deckVersion, eq(deckVersion.id, leagueRun.deckVersionId))
    .where(and(eq(deckVersion.deckId, deckId), eq(deckVersion.versionNo, versionNo), eq(leagueRun.status, "ended")));
  return rows.filter(isTrophy).map((r) => r.month).sort();
}

export interface MyRun {
  id: string;
  deckId: string;
  deckName: string;
  wins: number;
  losses: number;
}

/** The viewer's run in progress, for the play menu. */
export async function myRun(db: Conn, userId: string): Promise<MyRun | null> {
  const [r] = await db.select({ r: leagueRun, deckName: deck.name }).from(leagueRun).innerJoin(deck, eq(deck.id, leagueRun.deckId))
    .where(and(eq(leagueRun.userId, userId), eq(leagueRun.status, "active")));
  return r ? { id: r.r.id, deckId: r.r.deckId, deckName: r.deckName, wins: r.r.wins, losses: r.r.losses } : null;
}
