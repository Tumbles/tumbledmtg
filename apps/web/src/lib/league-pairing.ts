import { LEAGUE_PAIR_CAP, LEAGUE_REPEAT_WAIT_MS, LEAGUE_REPEATS_PER_RUN } from "./play-config";

/** A run waiting in the league queue. */
export interface Waiting {
  runId: string;
  userId: string;
  /** When it joined the queue (ms). */
  since: number;
}

/** What has been played in the league: matches that have a result or are in progress. */
export interface Meetings {
  /** Matches between two runs. */
  runs(a: string, b: string): number;
  /** Matches between two players, across all their runs. */
  players(a: string, b: string): number;
  /** Repeat matches the run has played: matches against a run it had already met. */
  repeats(run: string): number;
}

export interface PairingRules {
  repeatWaitMs: number;
  repeatsPerRun: number;
  cap: number;
}
export const LEAGUE_RULES: PairingRules = { repeatWaitMs: LEAGUE_REPEAT_WAIT_MS, repeatsPerRun: LEAGUE_REPEATS_PER_RUN, cap: LEAGUE_PAIR_CAP };

/**
 * Pairs the runs waiting in the queue (docs/spec-leagues.md, "Opponents", "Repeat", "League cap"). New
 * opponents come first, longest wait first. Only when no new pairing is left can two runs that have met play again:
 * both must have waited the repeat time, and neither may have a new opponent waiting, which no run left over has.
 */
export function pairWaiting(waiting: readonly Waiting[], h: Meetings, now: number, rules: PairingRules = LEAGUE_RULES): [Waiting, Waiting][] {
  const rest = [...waiting].sort((a, b) => a.since - b.since || a.runId.localeCompare(b.runId));
  const pairs: [Waiting, Waiting][] = [];
  const allowed = (a: Waiting, b: Waiting) => a.userId !== b.userId && h.players(a.userId, b.userId) < rules.cap;
  const fresh = (a: Waiting, b: Waiting) => allowed(a, b) && h.runs(a.runId, b.runId) === 0;
  const again = (a: Waiting, b: Waiting) =>
    allowed(a, b) && h.runs(a.runId, b.runId) > 0 && h.repeats(a.runId) < rules.repeatsPerRun && h.repeats(b.runId) < rules.repeatsPerRun
    && now - a.since >= rules.repeatWaitMs && now - b.since >= rules.repeatWaitMs;
  const take = (ok: (a: Waiting, b: Waiting) => boolean) => {
    for (const a of rest) {
      const b = rest.find((x) => x !== a && ok(a, x));
      if (!b) continue;
      pairs.push([a, b]);
      rest.splice(rest.indexOf(a), 1);
      rest.splice(rest.indexOf(b), 1);
      return true;
    }
    return false;
  };
  while (take(fresh));
  while (take(again));
  return pairs;
}

/** Meetings from the matches played so far, each as the two (run, player) pairs. */
export function meetingsOf(matches: readonly [{ runId: string; userId: string }, { runId: string; userId: string }][]): Meetings {
  const pair = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const runs = new Map<string, number>();
  const players = new Map<string, number>();
  const opponents = new Map<string, Map<string, number>>();
  for (const [x, y] of matches) {
    runs.set(pair(x.runId, y.runId), (runs.get(pair(x.runId, y.runId)) ?? 0) + 1);
    players.set(pair(x.userId, y.userId), (players.get(pair(x.userId, y.userId)) ?? 0) + 1);
    for (const [me, other] of [[x, y], [y, x]] as const) {
      const m = opponents.get(me.runId) ?? new Map<string, number>();
      m.set(other.runId, (m.get(other.runId) ?? 0) + 1);
      opponents.set(me.runId, m);
    }
  }
  return {
    runs: (a, b) => runs.get(pair(a, b)) ?? 0,
    players: (a, b) => players.get(pair(a, b)) ?? 0,
    repeats: (run) => [...(opponents.get(run)?.values() ?? [])].reduce((n, c) => n + Math.max(0, c - 1), 0),
  };
}
