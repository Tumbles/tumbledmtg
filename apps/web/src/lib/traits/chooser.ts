import { scaled, solve, type Floor, type Solution, type SolverDeck, type SolverPick } from "./solver";

/** A question for Brett: which side should score higher? Same trait and two decks, or the same deck and two traits. */
export interface Question {
  a: { trait: number; deck: number };
  b: { trait: number; deck: number };
}

/** How sure the present scores are that the higher side really is higher, for a gap on the 0 to 1 scale. */
const chance = (gap: number) => 1 / (1 + Math.exp(-6 * gap));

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
 * The question expected to move the scores the most: for each answer, how far every deck's scores would move, weighed by how
 * likely that answer looks now. A quick estimate picks the best candidates out of thousands; those are solved for real.
 */
export async function chooseQuestion(inp: ChooserInput): Promise<Question | null> {
  const { decks, pool, picks, solution, crossTraits } = inp;
  const rnd = inp.random ?? Math.random;
  const locked = inp.locked ?? null;
  if (pool.length < 2 || locked?.length === 0) return null;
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
  const guess = (q: Question) => {
    const gap = Math.abs(at(q.a) - at(q.b));
    const step = 0.1;
    const wrong = 1 - chance(gap);
    const fresh = 1 / (1 + (seen.get(`${q.a.trait}:${q.a.deck}`) ?? 0)) + 1 / (1 + (seen.get(`${q.b.trait}:${q.b.deck}`) ?? 0));
    return (wrong * (gap + step) + (1 - wrong) * Math.max(0, step - gap)) * reach(q) * (0.5 + fresh) * lean(q);
  };
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)]!;
  const tried = new Set<string>(inp.skip);
  const found: { q: Question; v: number }[] = [];
  const consider = (q: Question) => {
    const k = questionKey(q);
    if (tried.has(k)) return;
    tried.add(k);
    found.push({ q, v: guess(q) });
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
  found.sort((x, y) => y.v - x.v);
  // The best few of every kind go through, so the estimate alone never decides between kinds.
  const kinds = new Map<string, number>();
  const short = found.filter(({ q }) => {
    const kind = q.a.trait === q.b.trait ? String(q.a.trait) : "cross";
    const n = kinds.get(kind) ?? 0;
    kinds.set(kind, n + 1);
    return n < (only === null ? 5 : 25);
  });

  const before = solution.raw.map((r, t) => pool.map((d) => scaled(r[d]!, solution.top[t]!)));
  const change = (hi: Question["a"], lo: Question["a"]) => {
    const s = solve(decks, inp.cardCount, inp.traitCount, [...picks, { weight: 1, hi, lo }], { start: solution.y, top: solution.top, base: solution.base, sweeps: 60, rounds: 0, conflict: solution.conflict, costs: solution.costs, floor: inp.floor });
    let sum = 0;
    for (let t = 0; t < inp.traitCount; t++) pool.forEach((d, i) => { sum += Math.abs(scaled(s.raw[t]![d]!, s.top[t]!) - before[t]![i]!); });
    return sum;
  };
  let best: Question | null = null;
  let most = -1;
  for (const { q } of short) {
    if (await inp.stop?.()) return null;
    const p = chance(at(q.a) - at(q.b));
    const v = (p * change(q.a, q.b) + (1 - p) * change(q.b, q.a)) * lean(q);
    if (v > most) { most = v; best = q; }
  }
  return best;
}
