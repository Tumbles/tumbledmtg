import { and, asc, eq, gt, inArray, isNotNull, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { match, matchPlayer, rating, user } from "@/db/schema";
import { grow, growRd, newPlayer, playMatch, shown, type Glicko } from "./glicko";
import { displayName, type Tx } from "./play";

type Conn = Db | Tx;

/** Players with a rated match this recently are on the ladder. */
export const LADDER_DAYS = 90;
const DAY = 86_400_000;

// ── The rating engine: pure, over rated matches in order of end time ─────

export interface RatedSide {
  /** `u:<user id>`, `l:<legacy player id>` or `d:<name>` (an account that has been deleted). */
  key: string;
  userId: string | null;
}

export interface RatedMatch {
  id: string;
  format: string;
  endAt: number;
  sides: [RatedSide & { seat: number }, RatedSide & { seat: number }];
  /** For the first side: 1 win, 0.5 draw (old matches only), 0 loss. */
  score: number;
}

export interface PlayerState {
  key: string;
  format: string;
  userId: string | null;
  p: Glicko;
  lastAt: number;
  wins: number;
  losses: number;
  draws: number;
}

export interface Change {
  matchId: string;
  seat: number;
  before: number;
  after: number;
}

const stateKey = (key: string, format: string) => `${format}|${key}`;

/** Plays `m` on top of `states` (changed in place), returning each seat's shown rating before and after. */
export function applyMatch(states: Map<string, PlayerState>, m: RatedMatch): Change[] {
  const [a, b] = m.sides;
  const get = (s: RatedSide): PlayerState =>
    states.get(stateKey(s.key, m.format)) ?? { key: s.key, format: m.format, userId: s.userId, p: newPlayer(), lastAt: m.endAt, wins: 0, losses: 0, draws: 0 };
  const sa = get(a);
  const sb = get(b);
  const ga = grow(sa.p, m.endAt - sa.lastAt);
  const gb = grow(sb.p, m.endAt - sb.lastAt);
  const [na, nb] = playMatch(ga, gb, m.score);
  const set = (st: PlayerState, s: RatedSide, p: Glicko, score: number) => {
    st.p = p;
    st.lastAt = m.endAt;
    st.userId = s.userId ?? st.userId;
    if (score === 1) st.wins++; else if (score === 0) st.losses++; else st.draws++;
    states.set(stateKey(s.key, m.format), st);
  };
  set(sa, a, na, m.score);
  set(sb, b, nb, 1 - m.score);
  return [
    { matchId: m.id, seat: a.seat, before: shown(ga), after: shown(na) },
    { matchId: m.id, seat: b.seat, before: shown(gb), after: shown(nb) },
  ];
}

// ── Loading and saving ───────────────────────────────────────────────────

const sideKey = (p: { userId: string | null; legacyPlayerId: string | null; name: string }) =>
  p.userId ? `u:${p.userId}` : p.legacyPlayerId ? `l:${p.legacyPlayerId}` : `d:${p.name}`;

/** A match counts when it has a winner; an old match may also be a draw. */
const counts = and(eq(match.rated, true), eq(match.status, "finished"), isNotNull(match.finishedAt), or(isNotNull(match.winnerSeat), eq(match.legacy, true)));

async function loadMatches(db: Conn, ids?: string[]): Promise<RatedMatch[]> {
  const rows = await db
    .select({
      id: match.id, format: match.format, endAt: match.finishedAt, winner: match.winnerSeat, seat: matchPlayer.seat,
      userId: matchPlayer.userId, legacyPlayerId: matchPlayer.legacyPlayerId, name: matchPlayer.name,
    })
    .from(match)
    .innerJoin(matchPlayer, eq(matchPlayer.matchId, match.id))
    .where(ids ? and(counts, inArray(match.id, ids)) : counts)
    .orderBy(asc(match.finishedAt), asc(match.id), asc(matchPlayer.seat));
  const out: RatedMatch[] = [];
  for (let i = 0; i < rows.length; ) {
    const first = rows[i]!;
    const group = [];
    while (i < rows.length && rows[i]!.id === first.id) group.push(rows[i++]!);
    if (group.length !== 2) continue;
    const [a, b] = group as [(typeof rows)[number], (typeof rows)[number]];
    out.push({
      id: first.id, format: first.format, endAt: first.endAt!.getTime(),
      sides: [{ key: sideKey(a), userId: a.userId, seat: a.seat }, { key: sideKey(b), userId: b.userId, seat: b.seat }],
      score: first.winner === null ? 0.5 : first.winner === a.seat ? 1 : 0,
    });
  }
  return out;
}

async function saveStates(tx: Tx, states: Iterable<PlayerState>) {
  const rows = [...states].map((s) => ({
    playerKey: s.key, format: s.format, userId: s.userId, rating: s.p.rating, rd: s.p.rd, volatility: s.p.volatility,
    lastRatedAt: new Date(s.lastAt), wins: s.wins, losses: s.losses, draws: s.draws,
  }));
  for (let i = 0; i < rows.length; i += 500) {
    await tx.insert(rating).values(rows.slice(i, i + 500)).onConflictDoUpdate({
      target: [rating.playerKey, rating.format],
      set: {
        userId: sql`excluded.user_id`, rating: sql`excluded.rating`, rd: sql`excluded.rd`, volatility: sql`excluded.volatility`,
        lastRatedAt: sql`excluded.last_rated_at`, wins: sql`excluded.wins`, losses: sql`excluded.losses`, draws: sql`excluded.draws`,
      },
    });
  }
}

async function saveChanges(tx: Tx, changes: Change[]) {
  for (let i = 0; i < changes.length; i += 1000) {
    const chunk = JSON.stringify(changes.slice(i, i + 1000).map((c) => ({ id: c.matchId, seat: c.seat, b: c.before, a: c.after })));
    await tx.execute(sql`
      update match_player mp set shown_before = v.b, shown_after = v.a
      from jsonb_to_recordset(${chunk}::jsonb) as v(id text, seat int, b int, a int)
      where mp.match_id = v.id and mp.seat = v.seat`);
  }
}

const lock = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('ratings'))`);

/** Rebuilds every rating from all rated matches in order of end time, and each match's before and after. */
export async function recomputeIn(tx: Tx): Promise<void> {
  await lock(tx);
  const states = new Map<string, PlayerState>();
  const changes: Change[] = [];
  for (const m of await loadMatches(tx)) changes.push(...applyMatch(states, m));
  await tx.delete(rating);
  await tx.update(matchPlayer).set({ shownBefore: null, shownAfter: null }).where(or(isNotNull(matchPlayer.shownBefore), isNotNull(matchPlayer.shownAfter)));
  await saveStates(tx, states.values());
  await saveChanges(tx, changes);
}

export const recomputeRatings = (db: Db) => db.transaction(recomputeIn);

/**
 * Counts a rated match that has just ended (or whose result an organiser has changed). A match that ended after
 * every match already counted is added to the ratings; any other is a correction, so everything is rebuilt.
 */
export async function rateMatch(tx: Tx, matchId: string): Promise<void> {
  await lock(tx);
  const [m] = await tx.select({ rated: match.rated, finishedAt: match.finishedAt, format: match.format }).from(match).where(eq(match.id, matchId));
  if (!m?.rated) return;
  const [done] = await tx.select({ n: sql<number>`count(*)::int` }).from(matchPlayer).where(and(eq(matchPlayer.matchId, matchId), isNotNull(matchPlayer.shownAfter)));
  const [later] = m.finishedAt
    ? await tx.select({ id: match.id }).from(match).innerJoin(matchPlayer, eq(matchPlayer.matchId, match.id))
        .where(and(eq(match.rated, true), gt(match.finishedAt, m.finishedAt), isNotNull(matchPlayer.shownAfter))).limit(1)
    : [];
  if (done!.n > 0 || later) return recomputeIn(tx);
  const [rm] = await loadMatches(tx, [matchId]);
  if (!rm) return;
  const keys = rm.sides.map((s) => s.key);
  const states = new Map<string, PlayerState>();
  for (const r of await tx.select().from(rating).where(and(eq(rating.format, rm.format), inArray(rating.playerKey, keys)))) {
    states.set(stateKey(r.playerKey, r.format), {
      key: r.playerKey, format: r.format, userId: r.userId, p: { rating: r.rating, rd: r.rd, volatility: r.volatility },
      lastAt: r.lastRatedAt.getTime(), wins: r.wins, losses: r.losses, draws: r.draws,
    });
  }
  const changes = applyMatch(states, rm);
  await saveStates(tx, states.values());
  await saveChanges(tx, changes);
}

// ── Shown ratings and the ladder ─────────────────────────────────────────

type RatingRow = typeof rating.$inferSelect;

/** The shown rating at `now`: the uncertainty has grown since the last rated match. */
export function shownAt(r: Pick<RatingRow, "rating" | "rd" | "volatility" | "lastRatedAt">, now = Date.now()): number {
  const p = { rating: r.rating, rd: r.rd, volatility: r.volatility };
  return shown({ ...p, rd: growRd(p, now - r.lastRatedAt.getTime()) });
}

/** Shown ratings of players with an account, for seeding by rating. Players without a rated match are left out. */
export async function ratingsFor(db: Conn, userIds: readonly string[], format: string, now = Date.now()): Promise<Map<string, number>> {
  if (!userIds.length) return new Map();
  const rows = await db.select().from(rating).where(and(eq(rating.format, format), inArray(rating.userId, [...userIds])));
  return new Map(rows.map((r) => [r.userId!, shownAt(r, now)]));
}

export interface LadderRow {
  place: number;
  userId: string;
  name: string;
  username: string | null;
  rating: number;
  wins: number;
  losses: number;
}

/** Players with a rated match in the last 90 days, by shown rating; equal ratings share a place. */
export async function ladder(db: Conn, format: string, now = Date.now()): Promise<LadderRow[]> {
  const rows = await db
    .select({ r: rating, name: displayName, username: user.username })
    .from(rating)
    .innerJoin(user, eq(user.id, rating.userId))
    .where(and(eq(rating.format, format), isNotNull(rating.userId), gt(rating.lastRatedAt, new Date(now - LADDER_DAYS * DAY))));
  const list = rows.map((x) => ({ userId: x.r.userId!, name: x.name, username: x.username, rating: shownAt(x.r, now), wins: x.r.wins, losses: x.r.losses }))
    .sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));
  return list.map((x, i) => ({ ...x, place: list.findIndex((y) => y.rating === x.rating) + 1 || i + 1 }));
}

export interface PlayerRating {
  format: string;
  rating: number | null;
  place: number | null;
}

/** A player's shown rating and ladder place in each format; null when they aren't on the ladder. */
export async function playerRatings(db: Conn, userId: string, formats: readonly string[], now = Date.now()): Promise<PlayerRating[]> {
  const out: PlayerRating[] = [];
  for (const format of formats) {
    const row = (await ladder(db, format, now)).find((r) => r.userId === userId);
    out.push({ format, rating: row?.rating ?? null, place: row?.place ?? null });
  }
  return out;
}
