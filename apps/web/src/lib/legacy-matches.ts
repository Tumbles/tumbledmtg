import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "@/db";
import { legacyPlayer, legacyUser, match, matchPlayer, tournament, tournamentPlayer } from "@/db/schema";
import { recomputeIn } from "./ratings";

/** The parts of Challonge's API v1 match and participant objects (`matches.json`, `participants.json`) that we use. */
export interface ChallongeMatch {
  id: number;
  state: string;
  player1_id: number | null;
  player2_id: number | null;
  winner_id: number | null;
  scores_csv: string | null;
  round: number;
  completed_at: string | null;
  suggested_play_order?: number | null;
}
export interface ChallongeParticipant {
  id: number;
  name: string;
}

/** "2-1" is 2 games to 1; several sets ("2-0,1-2") add up. */
export function parseScores(csv: string | null, winnerIs: 1 | 2 | null): [number, number] {
  let a = 0, b = 0, seen = false;
  for (const set of (csv ?? "").split(",")) {
    const m = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(set);
    if (!m) continue;
    a += Number(m[1]);
    b += Number(m[2]);
    seen = true;
  }
  if (seen) return [a, b];
  return winnerIs === 1 ? [1, 0] : winnerIs === 2 ? [0, 1] : [0, 0];
}

const norm = (s: string) => s.trim().toLowerCase();

export interface ImportResult {
  added: number;
  skipped: number;
  unknownPlayers: string[];
}

/**
 * Imports the finished matches of one old Challonge tournament (already imported with `tournaments:import`) as
 * rated matches: no deck versions, no game logs, a match with no winner is a draw. Safe to repeat. The caller
 * rebuilds the ratings afterwards.
 */
export async function importChallongeMatches(db: Db, challongeId: number, participants: ChallongeParticipant[], matches: ChallongeMatch[]): Promise<ImportResult> {
  const tid = `challonge-${challongeId}`;
  const [t] = await db.select().from(tournament).where(eq(tournament.id, tid));
  if (!t) throw new Error(`Tournament ${tid} isn't imported: run tournaments:import first.`);
  const players = await db.select().from(tournamentPlayer).where(eq(tournamentPlayer.tournamentId, tid));
  const claimed = new Map((await db.select({ id: legacyUser.id, by: legacyUser.claimedBy }).from(legacyUser)).map((u) => [u.id, u.by]));
  const result: ImportResult = { added: 0, skipped: 0, unknownPlayers: [] };

  /** The seat for a Challonge participant: the account if there is one, else a legacy player. */
  const seats = new Map<number, { name: string; userId: string | null; legacyPlayerId: string }>();
  for (const p of participants) {
    const tp = players.find((x) => norm(x.name) === norm(p.name));
    if (!tp) { result.unknownPlayers.push(p.name); continue; }
    const userId = tp.userId ?? (tp.legacyUserId ? claimed.get(tp.legacyUserId) ?? null : null);
    const legacyPlayerId = tp.legacyUserId ? `lp-${tp.legacyUserId}` : `ln-${norm(tp.name)}`;
    await db.insert(legacyPlayer).values({ id: legacyPlayerId, name: tp.name, legacyUserId: tp.legacyUserId, userId }).onConflictDoNothing();
    seats.set(p.id, { name: tp.name, userId, legacyPlayerId });
  }

  const base = (t.finishedAt ?? t.startedAt ?? t.startsAt).getTime();
  let n = 0;
  for (const m of matches) {
    n++;
    const a = m.player1_id === null ? undefined : seats.get(m.player1_id);
    const b = m.player2_id === null ? undefined : seats.get(m.player2_id);
    if (m.state !== "complete" || !a || !b) { result.skipped++; continue; }
    const winnerSeat = m.winner_id === null ? null : m.winner_id === m.player1_id ? 1 : m.winner_id === m.player2_id ? 2 : -1;
    if (winnerSeat === -1) { result.skipped++; continue; }
    const [g1, g2] = parseScores(m.scores_csv, winnerSeat as 1 | 2 | null);
    const end = m.completed_at ? new Date(m.completed_at) : new Date(base + Math.abs(m.round) * 60_000 + (m.suggested_play_order ?? n) * 1000);
    const inserted = await db.insert(match).values({
      id: `${tid}-${m.id}`, format: t.format, bestOf: 3, clock: "none", source: "tournament", rated: true, status: "finished", winnerSeat,
      endReason: "legacy", tournamentId: tid, roundNo: m.round, legacy: true, createdAt: end, startedAt: end, finishedAt: end,
    }).onConflictDoNothing().returning({ id: match.id });
    if (!inserted.length) { result.skipped++; continue; }
    await db.insert(matchPlayer).values([[1, a, g1], [2, b, g2]].map(([seat, s, games]) => {
      const x = s as { name: string; userId: string | null; legacyPlayerId: string };
      return {
        matchId: `${tid}-${m.id}`, seat: seat as number, userId: x.userId, name: x.name, legacyPlayerId: x.legacyPlayerId, gamesWon: games as number,
        result: winnerSeat === null ? "draw" : winnerSeat === seat ? "win" : "loss",
      };
    }));
    result.added++;
  }
  return result;
}

/**
 * An old account has been claimed (or an admin links a legacy player to an account): the player's old matches and
 * tournament places move to the account, and the ratings are rebuilt.
 */
export async function linkLegacyPlayer(db: Db, legacyPlayerId: string, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [lp] = await tx.update(legacyPlayer).set({ userId }).where(eq(legacyPlayer.id, legacyPlayerId)).returning();
    if (!lp) return;
    await tx.update(matchPlayer).set({ userId }).where(and(eq(matchPlayer.legacyPlayerId, legacyPlayerId), isNull(matchPlayer.userId)));
    if (lp.legacyUserId) await tx.update(tournamentPlayer).set({ userId }).where(and(eq(tournamentPlayer.legacyUserId, lp.legacyUserId), isNull(tournamentPlayer.userId)));
    await recomputeIn(tx);
  });
}

/** Links the legacy players of a claimed old account. */
export async function linkLegacyUser(db: Db, legacyUserId: string, userId: string): Promise<void> {
  const rows = await db.select({ id: legacyPlayer.id }).from(legacyPlayer).where(eq(legacyPlayer.legacyUserId, legacyUserId));
  for (const r of rows) await linkLegacyPlayer(db, r.id, userId);
}
