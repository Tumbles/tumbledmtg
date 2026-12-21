/**
 * Pairings, standings, places and stars for tournaments (docs/spec-tournaments.md), without the database.
 * Players are identified by a key (the user ID).
 */
import { STARS_PER_HALVING, STARS_ZERO_AT } from "./tournament-config";

/** One table of one round: a match, or a bye (`b` null). */
export interface Pairing {
  round: number;
  table: number;
  a: string;
  b: string | null;
  /** The winner's key; null when there is no result yet, or the match ended with none (both players lose). */
  winner: string | null;
  /** The result is in (a bye is always done). */
  done: boolean;
  gamesA: number;
  gamesB: number;
}

export type Rng = () => number;

export function shuffle<T>(xs: readonly T[], rng: Rng = Math.random): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const isBye = (p: Pairing) => p.b === null;
/** The player who lost a match that has a winner. */
const loserOf = (p: Pairing) => (p.done && p.b !== null && p.winner ? (p.winner === p.a ? p.b : p.a) : null);
/** Players who are out after this pairing: the loser, or both when it ended with no result. */
const outOf = (p: Pairing) => (!p.done || isBye(p) ? [] : p.winner ? [loserOf(p)!] : [p.a, p.b!]);

// ── Single elimination ───────────────────────────────────────────────────

export const bracketSize = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(2, n)));
export const bracketRounds = (n: number) => Math.log2(bracketSize(n));

/** Seed numbers in bracket order: 8 → 1 8 4 5 2 7 3 6. */
export function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

export interface NewPairing {
  table: number;
  a: string;
  b: string | null;
  /** Double elimination's Grand Final; `a` came through the winners bracket. */
  grandFinal?: boolean;
}

/** Round 1 of a bracket for players in seed order. The top seeds get the byes. */
export function bracketRound1(seeded: readonly string[]): NewPairing[] {
  const order = seedOrder(bracketSize(seeded.length));
  const out: NewPairing[] = [];
  for (let t = 0; t < order.length / 2; t++) {
    const a = seeded[order[2 * t]! - 1] ?? null;
    const b = seeded[order[2 * t + 1]! - 1] ?? null;
    if (a) out.push({ table: t + 1, a, b });
    else if (b) out.push({ table: t + 1, a: b, b: null });
  }
  return out;
}

/**
 * The next round of a bracket from the previous one (`prev`, its `tables` tables): table t gets the winners of
 * tables 2t-1 and 2t. A slot whose match ended with no result (or a removed player) is empty, and the other
 * player gets a bye. When `prev` is the semifinals, table 2 is the 3rd-place match between their losers.
 */
export function bracketNext(prev: readonly Pairing[], tables: number, out: ReadonlySet<string> = new Set()): NewPairing[] {
  const at = (t: number) => prev.find((p) => p.table === t);
  const winner = (t: number) => {
    const w = at(t)?.winner ?? null;
    return w && !out.has(w) ? w : null;
  };
  const next: NewPairing[] = [];
  const add = (table: number, x: string | null, y: string | null) => {
    if (x) next.push({ table, a: x, b: y });
    else if (y) next.push({ table, a: y, b: null });
  };
  for (let t = 1; t <= tables / 2; t++) add(t, winner(2 * t - 1), winner(2 * t));
  if (tables === 2) {
    const loser = (t: number) => {
      const p = at(t);
      const l = p ? loserOf(p) : null;
      return l && !out.has(l) ? l : null;
    };
    add(2, loser(1), loser(2));
  }
  return next;
}

/**
 * Places in a finished bracket (`rounds[0]` is round 1): the final and the 3rd-place match decide 1st to 4th,
 * and the players knocked out in each earlier round share the places after everyone still in.
 */
export function bracketPlaces(rounds: readonly (readonly Pairing[])[], offset = 0): Map<string, [number, number]> {
  const places = new Map<string, [number, number]>();
  const last = rounds.length - 1;
  const set = (k: string, lo: number, hi = lo) => places.set(k, [offset + lo, offset + hi]);
  const final = rounds[last]?.find((p) => p.table === 1);
  if (final) {
    if (isBye(final)) set(final.a, 1);
    else if (final.winner) { set(final.winner, 1); set(loserOf(final)!, 2); }
    else { set(final.a, 1, 2); set(final.b!, 1, 2); }
  }
  const third = last >= 1 ? rounds[last]?.find((p) => p.table === 2) : undefined;
  if (third) {
    if (isBye(third)) set(third.a, 3);
    else if (third.winner) { set(third.winner, 3); set(loserOf(third)!, 4); }
    else { set(third.a, 3, 4); set(third.b!, 3, 4); }
  }
  let placed = Math.max(0, ...[...places.values()].map(([, hi]) => hi - offset));
  for (let r = last; r >= 0; r--) {
    const gone = rounds[r]!.flatMap(outOf).filter((k) => !places.has(k));
    if (!gone.length) continue;
    for (const k of gone) set(k, placed + 1, placed + gone.length);
    placed += gone.length;
  }
  return places;
}

// ── Double elimination ───────────────────────────────────────────────────
//
// With a bracket of 2^k: winners round r is played in tournament round r (r = 1..k), losers round j in tournament
// round j + 1 (j = 1..2k-2), and the Grand Final in round 2k. Losers-bracket tables are numbered from LOSERS + 1.

export const LOSERS = 1000;
export const doubleRounds = (n: number) => 2 * bracketRounds(n);

/** The tables of losers round j in a bracket of `size`. */
export const losersTables = (size: number, j: number) => size / 2 ** (Math.ceil(j / 2) + 1);

/** The winners table whose loser drops to table t of losers round 2m (mirrored every other time, to put off rematches). */
export const dropTable = (size: number, m: number, t: number) => (m % 2 ? size / 2 ** (m + 1) - t + 1 : t);

/** Tournament round `round` (2 or later) from the rounds before it (`prev[0]` is round 1). */
export function doubleNext(prev: readonly (readonly Pairing[])[], n: number, round: number, out: ReadonlySet<string> = new Set()): NewPairing[] {
  const size = bracketSize(n), k = bracketRounds(n);
  const at = (r: number, t: number) => prev[r - 1]?.find((p) => p.table === t);
  const stays = (x: string | null) => (x && !out.has(x) ? x : null);
  const winner = (r: number, t: number) => stays(at(r, t)?.winner ?? null);
  const loser = (r: number, t: number) => {
    const p = at(r, t);
    return stays(p ? loserOf(p) : null);
  };
  const next: NewPairing[] = [];
  const add = (table: number, x: string | null, y: string | null, extra: Partial<NewPairing> = {}) => {
    if (x) next.push({ table, a: x, b: y, ...extra });
    else if (y) next.push({ table, a: y, b: null });
  };
  if (round === 2 * k) {
    const w = winner(k, 1), l = winner(2 * k - 1, LOSERS + 1);
    add(1, w, l, w && l ? { grandFinal: true } : {});
    return next;
  }
  if (round <= k) for (let t = 1; t <= size / 2 ** round; t++) add(t, winner(round - 1, 2 * t - 1), winner(round - 1, 2 * t));
  const j = round - 1;
  for (let t = 1; t <= losersTables(size, j); t++) {
    if (j === 1) add(LOSERS + t, loser(1, 2 * t - 1), loser(1, 2 * t));
    else if (j % 2 === 0) add(LOSERS + t, winner(round - 1, LOSERS + t), loser(j / 2 + 1, dropTable(size, j / 2, t)));
    else add(LOSERS + t, winner(round - 1, LOSERS + 2 * t - 1), winner(round - 1, LOSERS + 2 * t));
  }
  return next;
}

/** Places in a finished double elimination: the Grand Final decides 1st and 2nd; the rest by when they went out. */
export function doublePlaces(rounds: readonly (readonly Pairing[])[]): Map<string, [number, number]> {
  const places = new Map<string, [number, number]>();
  const final = rounds.at(-1)?.find((p) => p.table === 1);
  if (final) {
    if (isBye(final)) places.set(final.a, [1, 1]);
    else if (final.winner) { places.set(final.winner, [1, 1]); places.set(loserOf(final)!, [2, 2]); }
    else { places.set(final.a, [1, 2]); places.set(final.b!, [1, 2]); }
  }
  let placed = Math.max(0, ...[...places.values()].map(([, hi]) => hi));
  for (let r = rounds.length - 2; r >= 0; r--) {
    // A winners-bracket loss with a winner only drops the player to the losers bracket
    const gone = rounds[r]!.filter((p) => p.table > LOSERS || !p.winner).flatMap(outOf).filter((x) => !places.has(x));
    for (const x of gone) places.set(x, [placed + 1, placed + gone.length]);
    placed += gone.length;
  }
  return places;
}

// ── Round robin (3 players) ──────────────────────────────────────────────

/** The three rounds for players in a random order: each player sits out one. */
export const ROUND_ROBIN: readonly [number, number][] = [[0, 1], [0, 2], [1, 2]];

/** Places by match wins; two tied players by their match with each other; three at 1–1 all place 3rd. */
export function roundRobinPlaces(players: readonly string[], ps: readonly Pairing[]): Map<string, [number, number]> {
  const wins = new Map(players.map((k) => [k, ps.filter((p) => p.winner === k && !isBye(p)).length]));
  const groups = [...new Set(wins.values())].sort((x, y) => y - x).map((w) => players.filter((k) => wins.get(k) === w));
  const places = new Map<string, [number, number]>();
  if (groups.length === 1 && players.length === 3) {
    for (const k of players) places.set(k, [3, 3]);
    return places;
  }
  let next = 1;
  for (const g of groups) {
    if (g.length === 2) {
      const h2h = ps.find((p) => (p.a === g[0] && p.b === g[1]) || (p.a === g[1] && p.b === g[0]));
      if (h2h?.winner) {
        places.set(h2h.winner, [next, next]);
        places.set(loserOf(h2h)!, [next + 1, next + 1]);
        next += 2;
        continue;
      }
    }
    for (const k of g) places.set(k, [next, next + g.length - 1]);
    next += g.length;
  }
  return places;
}

// ── Swiss ────────────────────────────────────────────────────────────────

export interface Standing {
  key: string;
  points: number;
  wins: number;
  losses: number;
  byes: number;
  gameWins: number;
  gameLosses: number;
  /** Match-win, opponents' match-win, game-win and opponents' game-win percentages (0 to 1). */
  mwp: number;
  omw: number;
  gwp: number;
  ogw: number;
  dropped: boolean;
  opponents: string[];
}

const FLOOR = 1 / 3;
const pct = (won: number, played: number) => (played ? Math.max(FLOOR, won / played) : FLOOR);

/**
 * Standings from Swiss pairings: 1 point per match win, 0.5 for a bye. Tiebreakers: opponents' match-win
 * percentage, game-win percentage, opponents' game-win percentage, each at least 33%, byes left out.
 */
export function swissStandings(players: readonly string[], ps: readonly Pairing[], dropped: ReadonlySet<string> = new Set()): Standing[] {
  const rows = new Map<string, Standing>(players.map((k) => [k, {
    key: k, points: 0, wins: 0, losses: 0, byes: 0, gameWins: 0, gameLosses: 0, mwp: 0, omw: 0, gwp: 0, ogw: 0, dropped: dropped.has(k), opponents: [],
  }]));
  for (const p of ps) {
    if (!p.done) continue;
    const a = rows.get(p.a);
    if (isBye(p)) {
      if (a) { a.points += 0.5; a.byes++; }
      continue;
    }
    const b = rows.get(p.b!);
    for (const [me, them, gw, gl] of [[a, p.b!, p.gamesA, p.gamesB], [b, p.a, p.gamesB, p.gamesA]] as const) {
      if (!me) continue;
      me.opponents.push(them);
      me.gameWins += gw;
      me.gameLosses += gl;
      if (p.winner === me.key) { me.wins++; me.points += 1; } else me.losses++;
    }
  }
  for (const r of rows.values()) {
    r.mwp = pct(r.wins, r.wins + r.losses);
    r.gwp = pct(r.gameWins, r.gameWins + r.gameLosses);
  }
  for (const r of rows.values()) {
    const opp = r.opponents.map((k) => rows.get(k)).filter((x): x is Standing => Boolean(x));
    r.omw = opp.length ? opp.reduce((s, o) => s + o.mwp, 0) / opp.length : 0;
    r.ogw = opp.length ? opp.reduce((s, o) => s + o.gwp, 0) / opp.length : 0;
  }
  return [...rows.values()].sort(compareStandings);
}

export const compareStandings = (x: Standing, y: Standing) =>
  y.points - x.points || y.omw - x.omw || y.gwp - x.gwp || y.ogw - x.ogw;

/** Places from standings; players equal on points and every tiebreaker share a place. */
export function standingPlaces(rows: readonly Standing[], offset = 0): Map<string, [number, number]> {
  const places = new Map<string, [number, number]>();
  for (let i = 0; i < rows.length;) {
    let j = i + 1;
    while (j < rows.length && compareStandings(rows[i]!, rows[j]!) === 0) j++;
    for (let k = i; k < j; k++) places.set(rows[k]!.key, [offset + i + 1, offset + j]);
    i = j;
  }
  return places;
}

const pairKey = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`);

/**
 * A Swiss round. Round 1 pairs the top half of the seeding with the bottom half; later rounds pair players
 * within their point group at random, with no rematches (falling back to a rematch only when nothing else
 * works). With an odd number of players, the bye goes to the lowest-placed player who hasn't had one.
 */
export function swissPair(active: readonly Standing[], ps: readonly Pairing[], firstRound: boolean, rng: Rng = Math.random): NewPairing[] {
  const order = [...active];
  const out: NewPairing[] = [];
  let bye: string | null = null;
  if (order.length % 2 === 1) {
    const hadBye = new Set(ps.filter(isBye).map((p) => p.a));
    const i = [...order].reverse().findIndex((r) => !hadBye.has(r.key));
    const at = i < 0 ? order.length - 1 : order.length - 1 - i;
    bye = order.splice(at, 1)[0]!.key;
  }
  let keys: string[];
  if (firstRound) {
    const half = order.length / 2;
    keys = order.slice(0, half).flatMap((r, i) => [r.key, order[half + i]!.key]);
  } else {
    const played = new Set(ps.filter((p) => p.b !== null).map((p) => pairKey(p.a, p.b!)));
    const groups = [...new Set(order.map((r) => r.points))].sort((x, y) => y - x);
    const sorted = groups.flatMap((pts) => shuffle(order.filter((r) => r.points === pts).map((r) => r.key), rng));
    keys = pairUp(sorted, (x, y) => !played.has(pairKey(x, y))) ?? pairUp(sorted, () => true)!;
  }
  for (let i = 0; i < keys.length; i += 2) out.push({ table: i / 2 + 1, a: keys[i]!, b: keys[i + 1]! });
  if (bye) out.push({ table: out.length + 1, a: bye, b: null });
  return out;
}

/** Pairs keys in order, each with the earliest allowed partner after it, backtracking when stuck. */
function pairUp(keys: readonly string[], ok: (x: string, y: string) => boolean): string[] | null {
  if (!keys.length) return [];
  const [first, ...rest] = keys;
  for (let i = 0; i < rest.length; i++) {
    if (!ok(first!, rest[i]!)) continue;
    const tail = pairUp([...rest.slice(0, i), ...rest.slice(i + 1)], ok);
    if (tail) return [first!, rest[i]!, ...tail];
  }
  return null;
}

// ── Stars ────────────────────────────────────────────────────────────────

/**
 * A deck's stars for place `lo`–`hi` in a field of `n` (docs/architecture.md, "Stars"): tied places use their
 * average, rounded half up, 0 to 5. No stars without 1st place or 2 match wins (a bye counts as half a win);
 * only 1st place can earn 5.
 */
export function starsFor(n: number, lo: number, hi: number, matchWins: number): number {
  const first = lo === 1 && hi === 1;
  if (!first && matchWins < 2) return 0;
  const p = (lo + hi) / 2;
  const s = Math.floor(STARS_PER_HALVING * Math.log2(n / (STARS_ZERO_AT * p)) + 0.5);
  return Math.min(first ? 5 : 4, Math.max(0, s));
}

/** Match wins for the stars rule: a bye is half a win. */
export const matchWinsOf = (key: string, ps: readonly Pairing[]) =>
  ps.reduce((n, p) => n + (p.a === key && isBye(p) ? 0.5 : p.done && p.winner === key ? 1 : 0), 0);
