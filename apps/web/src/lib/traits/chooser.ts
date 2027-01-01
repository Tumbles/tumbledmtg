import { scaled, solve, type Floor, type Shared, type Solution, type SolverDeck, type SolverPick } from "./solver";

/** A question for Brett: which side should score higher? Same trait and two decks, or the same deck and two traits. */
export interface Question {
  a: { trait: number; deck: number };
  b: { trait: number; deck: number };
}

export const questionKey = (q: Question) => {
  const s = [q.a, q.b].map((x) => `${x.trait}:${x.deck}`).sort();
  return s.join("|");
};

/** How much an expected change counts for each deck in the question that isn't legal today. */
export const ILLEGAL_FACTOR = 0.75;

/** How much more an expected change counts for each deck in the question that has a star. */
export const STAR_FACTOR = 1.05;

/** How much more an expected change counts when the higher side of the question scores 100 now; in proportion below that. */
export const HIGH_BONUS = 1;

export interface ChooserInput {
  decks: readonly SolverDeck[];
  cardCount: number;
  traitCount: number;
  /** Decks that may be asked about. */
  pool: readonly number[];
  /** Per deck: legal today. Questions lean towards these. */
  legal: readonly boolean[];
  /** Per deck: has a star. Questions lean weakly towards these. */
  starred: readonly boolean[];
  illegalFactor?: number;
  starFactor?: number;
  highBonus?: number;
  /** Ask only which of two decks is higher for this trait. */
  only?: number | null;
  /** Ask only questions that involve one of these decks. */
  locked?: readonly number[] | null;
  /** Traits that may be compared with each other. */
  crossTraits: readonly number[];
  picks: readonly SolverPick[];
  floor?: Floor;
  solution: Solution;
  /** Questions already answered or waiting. */
  skip: ReadonlySet<string>;
  random?: () => number;
  /** Checked between candidates: true gives up, because a newer answer is waiting. */
  stop?: () => Promise<boolean>;
}

/**
 * How likely the first side of a question is to be the higher one. Fitted to 865 of Brett's answers, each predicted from those
 * before it. A score alone says little, because the solver never gives more than the answers call for. What counts:
 * - the gap between the scores (hardly more for a large gap than for a medium one);
 * - the share of comparisons each side won;
 * - how many earlier answers already settle the question: losses of one side to something no higher than the other, and wins over
 *   something no lower. With one of those, the other answer still came 32% of the time, with two 22%, with five or more 6%;
 * - how far below something a side beat the other one scores, which counts for more the more that side has won.
 */
function beliefs(at: (s: Question["a"]) => number, picks: readonly SolverPick[]): (q: Question) => number {
  const records = new Map<string, { beat: number[]; lostTo: number[] }>();
  const none = { beat: [], lostTo: [] };
  const key = (s: Question["a"]) => `${s.trait}:${s.deck}`;
  const of = (s: Question["a"]) => {
    if (!records.has(key(s))) records.set(key(s), { beat: [], lostTo: [] });
    return records.get(key(s))!;
  };
  for (const p of picks) if (!p.equal) {
    of(p.hi).beat.push(at(p.lo));
    of(p.lo).lostTo.push(at(p.hi));
  }
  /** What one side's own answers say for it against something at `other`. */
  const own = (s: Question["a"], other: number) => {
    const { beat, lostTo } = records.get(key(s)) ?? none;
    const above = Math.max(-1, ...beat) - other;
    return 2 * (beat.length - lostTo.length) / (beat.length + lostTo.length + 2)
      + 0.46 * (above > 0 ? above / (above + 0.05) : 0) * Math.log1p(beat.length)
      + 0.16 * Math.log1p(beat.filter((x) => x >= other - 0.03).length)
      - Math.log1p(lostTo.filter((x) => x <= other + 0.03).length);
  };
  return (q) => {
    const [x, y] = [at(q.a), at(q.b)];
    return 1 / (1 + Math.exp(-(0.82 * ((x - y) / (Math.abs(x - y) + 0.1)) + own(q.a, y) - own(q.b, x))));
  };
}

/** How much of a question the earlier ones leave open: 1 when it has nothing to do with them, near 0 when they settle it, such as
 * the same comparison between two other copies of the decks. Only what was asked counts, not the answers. */
function openness(decks: readonly SolverDeck[], cardCount: number, traitCount: number, asked: readonly Question[]): (q: Question) => number {
  const row = (q: Question) => {
    const m = new Map<number, number>();
    for (const [side, sign] of [[q.a, 1], [q.b, -1]] as const) {
      const d = decks[side.deck]!;
      d.cards.forEach((c, i) => m.set(side.trait * cardCount + c, (m.get(side.trait * cardCount + c) ?? 0) + sign * d.amounts[i]!));
    }
    return [...m].filter(([, v]) => Math.abs(v) > 1e-12);
  };
  const dense = new Float64Array(cardCount * traitCount);
  const rows = asked.map(row);
  const n = rows.length;
  const dots = (r: [number, number][]) => {
    for (const [f, v] of r) dense[f] = v;
    const out = Float64Array.from(rows, (x) => { let t = 0; for (const [f, v] of x) t += v * dense[f]!; return t; });
    for (const [f] of r) dense[f] = 0;
    return out;
  };
  // Cholesky factor of the products of all asked questions with each other.
  const L: Float64Array[] = [];
  const solveL = (k: Float64Array, upTo: number) => {
    const z = new Float64Array(upTo);
    for (let i = 0; i < upTo; i++) {
      let t = k[i]!;
      const l = L[i]!;
      for (let j = 0; j < i; j++) t -= l[j]! * z[j]!;
      z[i] = t / l[i]!;
    }
    return z;
  };
  for (let i = 0; i < n; i++) {
    const k = dots(rows[i]!);
    const z = solveL(k, i);
    const l = new Float64Array(i + 1);
    l.set(z);
    l[i] = Math.sqrt(Math.max(1e-9, k[i]! + DOUBT - z.reduce((a, b) => a + b * b, 0)));
    L.push(l);
  }
  return (q) => {
    const r = row(q);
    const size = r.reduce((a, [, v]) => a + v * v, 0);
    if (size < 1e-9) return 0;
    return Math.max(0, 1 - solveL(dots(r), n).reduce((a, b) => a + b * b, 0) / size) * size / (size + DOUBT);
  };
}

/** How far one answer is from settling its own question; a question's own size is the sum of its squared differences in cards, about 20. */
const DOUBT = 5;

/** How many questions about a locked deck are tried. More than there are decks, so all of them when a trait is chosen. */
const TRIES = 300;

/**
 * The question expected to move the scores the most: for each answer, how far every deck's scores would move, weighed by how
 * likely that answer looks now, and by how much the earlier questions leave open. A
 * question whose answer looks certain counts for less still, since a very unlikely answer would move the scores enormously. A quick estimate picks the best candidates out of thousands; those are solved for real.
 * With one deck locked, only how far that deck's own score would move counts, however little that is, and less the more certain the answer looks. Every question about it is
 * then tried with a short solve instead of the estimate, and the best of those are solved for real.
 */
export async function chooseQuestion(inp: ChooserInput): Promise<Question | null> {
  const { decks, pool, picks, solution, crossTraits } = inp;
  const rnd = inp.random ?? Math.random;
  const locked = inp.locked ?? null;
  if (pool.length < 2 || locked?.length === 0) return null;
  /** The one deck all questions are about. */
  const own = locked?.length === 1 ? locked[0]! : null;
  const at = (s: { trait: number; deck: number }) => scaled(solution.raw[s.trait]![s.deck]!, solution.top[s.trait]!);

  // How many decks play each card: a comparison about widely played cards moves more decks.
  const played = new Float64Array(inp.cardCount);
  for (const d of pool) for (const c of decks[d]!.cards) played[c]!++;
  const reach = (q: Question) => {
    const diff = new Map<number, number>();
    const A = decks[q.a.deck]!;
    A.cards.forEach((c, i) => diff.set(c, A.amounts[i]!));
    if (q.a.trait === q.b.trait) {
      const B = decks[q.b.deck]!;
      B.cards.forEach((c, i) => diff.set(c, (diff.get(c) ?? 0) - B.amounts[i]!));
    }
    let moved = 0;
    let size = 0;
    for (const [c, v] of diff) { moved += Math.abs(v) * played[c]!; size += v * v; }
    return size > 0 ? moved / (1 + size) : 0;
  };
  const seen = new Map<string, number>();
  for (const p of picks) for (const s of [p.hi, p.lo]) seen.set(`${s.trait}:${s.deck}`, (seen.get(`${s.trait}:${s.deck}`) ?? 0) + 1);

  const lean = (q: Question) => {
    const f = inp.illegalFactor ?? ILLEGAL_FACTOR;
    const star = inp.starFactor ?? STAR_FACTOR;
    const each = (d: number) => (inp.legal[d] ? 1 : f) * (inp.starred[d] ? star : 1);
    const high = 1 + (inp.highBonus ?? HIGH_BONUS) * Math.max(at(q.a), at(q.b));
    return high * each(q.a.deck) * (q.a.deck === q.b.deck ? 1 : each(q.b.deck));
  };
  const left = openness(decks, inp.cardCount, inp.traitCount, picks.map((p) => ({ a: p.hi, b: p.lo })));
  const first = beliefs(at, picks);
  const guess = (q: Question) => {
    const gap = Math.abs(at(q.a) - at(q.b));
    const step = 0.1;
    const pa = first(q);
    const wrong = at(q.a) >= at(q.b) ? 1 - pa : pa;
    const fresh = 1 / (1 + (seen.get(`${q.a.trait}:${q.a.deck}`) ?? 0)) + 1 / (1 + (seen.get(`${q.b.trait}:${q.b.deck}`) ?? 0));
    return (wrong * (gap + step) + (1 - wrong) * Math.max(0, step - gap)) * reach(q) * (0.5 + fresh) * lean(q) * 4 * wrong * (1 - wrong);
  };
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)]!;
  const tried = new Set<string>(inp.skip);
  const found: { q: Question; v: number; open: number }[] = [];
  const consider = (q: Question) => {
    const k = questionKey(q);
    if (tried.has(k)) return;
    tried.add(k);
    const open = own === null ? left(q) : 1;
    found.push({ q, open, v: own === null ? guess(q) * open : rnd() });
  };
  const only = inp.only ?? null;
  for (let t = 0; t < inp.traitCount; t++) if (only === null || only === t) for (let i = 0; i < (only === null ? 500 : 2500); i++) {
    const a = pick(locked ?? pool);
    const b = pick(pool);
    if (a !== b) consider({ a: { trait: t, deck: a }, b: { trait: t, deck: b } });
  }
  if (only === null && crossTraits.length > 1) for (let i = 0; i < 500; i++) {
    const deck = pick(locked ?? pool);
    const t = pick(crossTraits);
    const u = pick(crossTraits);
    if (t !== u) consider({ a: { trait: t, deck }, b: { trait: u, deck } });
  }
  const before = solution.raw.map((r, t) => pool.map((d) => scaled(r[d]!, solution.top[t]!)));
  const shared: Shared = {};
  const change = (hi: Question["a"], lo: Question["a"], sweeps = 60) => {
    const s = solve(decks, inp.cardCount, inp.traitCount, [...picks, { weight: 1, hi, lo }], { start: solution.y, top: solution.top, base: solution.base, sweeps, rounds: 0, shared, conflict: solution.conflict, costs: solution.costs, floor: inp.floor });
    if (own !== null) return [...new Set([hi.trait, lo.trait])].reduce((n, t) => n + Math.abs(scaled(s.raw[t]![own]!, s.top[t]!) - at({ trait: t, deck: own })), 0);
    let sum = 0;
    for (let t = 0; t < inp.traitCount; t++) pool.forEach((d, i) => { sum += Math.abs(scaled(s.raw[t]![d]!, s.top[t]!) - before[t]![i]!); });
    return sum;
  };
  const expected = (q: Question, sweeps?: number) => {
    const p = first(q);
    return (p * change(q.a, q.b, sweeps) + (1 - p) * change(q.b, q.a, sweeps)) * (own === null ? 1 : 4 * p * (1 - p));
  };
  found.sort((x, y) => y.v - x.v);
  if (own !== null) {
    // In random order until here, so a random part of them if there are too many to try.
    found.length = Math.min(found.length, TRIES);
    for (const [i, x] of found.entries()) {
      if (i % 10 === 0 && await inp.stop?.()) return null;
      x.v = expected(x.q, 6);
    }
    found.sort((x, y) => y.v - x.v);
    found.length = Math.min(found.length, 12);
  }
  // The best few of every kind go through, so the estimate alone never decides between kinds.
  const kinds = new Map<string, number>();
  const short = found.filter(({ q }) => {
    const kind = q.a.trait === q.b.trait ? String(q.a.trait) : "cross";
    const n = kinds.get(kind) ?? 0;
    kinds.set(kind, n + 1);
    return own !== null || n < (only === null ? 5 : 25);
  });

  let best: Question | null = null;
  let most = -1;
  for (const { q, open } of short) {
    if (await inp.stop?.()) return null;
    const p = first(q);
    const moved = expected(q);
    const v = own === null ? moved * lean(q) * open * 4 * p * (1 - p) : moved;
    if (v > most) { most = v; best = q; }
  }
  return best;
}
