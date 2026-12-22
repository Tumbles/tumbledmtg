/**
 * Works out how much each card adds to each trait from Brett's comparisons.
 *
 * A deck's raw score for a trait is the sum of what its main-deck cards add, averaged over the deck's size; a card never
 * takes anything away. Each comparison asks for a gap of 1 between two raw scores. Among all answers that satisfy the
 * comparisons, the solver takes the one where few cards carry the score: a card costs the same however it is used, plus a
 * small extra (RIDGE) that only settles ties, so cards no comparison can tell apart share evenly. Raw scores are
 * then divided by the most extreme compared deck's, so the size of the gap has no meaning of its own.
 *
 * An "=" comparison asks for two displayed scores at most 20 points apart, which is a fifth of the most extreme compared
 * deck's raw score. That deck isn't known beforehand, so the solver takes the one from its last round and goes again if
 * another deck has passed it. Raising that deck is one way to bring two others within 20 points.
 *
 * Weights (10x, 2x, 1x, 0.1x) are used only if the comparisons can't all be satisfied at once.
 */
export interface SolverDeck {
  /** Card indexes, and copies divided by `scale` of that card (fewer for a deck of over 60 cards, so its score is an average). */
  cards: Int32Array;
  amounts: Float64Array;
}

export interface SolverPick {
  weight: number;
  /** The trait and deck that should score higher, and the one that should score lower. Either the traits or the decks are equal. */
  hi: { trait: number; deck: number };
  lo: { trait: number; deck: number };
  /** The two sides should be close instead, and which is `hi` means nothing. */
  equal?: boolean;
}

export interface Solution {
  /** What a full `scale` of each card adds, per trait. */
  weights: Float64Array[];
  /** Raw score per trait and deck. */
  raw: Float64Array[];
  /** Raw score of the most extreme compared deck, per trait; 0 if the trait has no comparisons. */
  top: number[];
  /** The most extreme compared deck per trait; -1 if none scores. */
  lead: number[];
  /** Dual values, to start the next solve from. */
  y: Float64Array;
  /** The comparisons can't all be satisfied, so weights were used. */
  conflict: boolean;
}

/** How far apart two "=" sides may be, on the 0 to 1 scale. */
export const NEAR = 0.2;
const RIDGE = 0.1;
/** How hard a 1x comparison can pull once the comparisons conflict. Reaching it is also the sign that they do. */
const FORCE = 300;

/** Displayed score, 0 to 1. */
export const scaled = (raw: number, top: number) => (top > 1e-9 ? Math.min(1, Math.max(0, raw / top)) : 0);

export function solve(decks: readonly SolverDeck[], cardCount: number, traitCount: number, picks: readonly SolverPick[], opts: { start?: Float64Array; top?: number[]; lead?: number[]; sweeps?: number; rounds?: number; conflict?: boolean } = {}): Solution {
  // An "=" is two demands: neither side more than NEAR above the other.
  const demands = picks.flatMap((p) => (p.equal ? [p, { ...p, hi: p.lo, lo: p.hi }] : [p]));
  const N = demands.length;
  const y = new Float64Array(N);
  if (opts.start) y.set(opts.start.subarray(0, N));
  let lead = opts.lead ? [...opts.lead] : Array.from({ length: traitCount }, () => -1);
  const equals = picks.some((p) => p.equal);
  let top = opts.top ? [...opts.top] : Array.from({ length: traitCount }, () => 0);
  const cross = picks.some((p) => p.hi.trait !== p.lo.trait);
  const maxSweeps = opts.sweeps ?? 4000;
  const G = new Float64Array(cardCount * traitCount);
  let conflict = opts.conflict ?? false;
  let raw: Float64Array[] = [];
  let weights: Float64Array[] = [];

  const run = () => {
    // Traits compared with each other are measured against their own tops.
    const known = top.filter((t) => t > 0);
    const mean = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1;
    const cols = demands.map((p) => {
      const m = new Map<number, number>();
      const across = p.hi.trait !== p.lo.trait;
      // For "=": lo - hi + NEAR * top >= 0. Until both traits have a most extreme deck there is nothing to measure by.
      const [hi, lo] = [p.hi, p.lo].map((s) => ({ ...s, lead: lead[s.trait]! })) as [typeof p.hi & { lead: number }, typeof p.lo & { lead: number }];
      if (p.equal && (hi.lead < 0 || lo.lead < 0)) return { ids: new Int32Array(0), vals: new Float64Array(0) };
      const terms: [side: { trait: number; deck: number }, factor: number][] = p.equal
        ? [[lo, 1], [hi, -1], [{ trait: hi.trait, deck: hi.lead }, NEAR / 2], [{ trait: lo.trait, deck: lo.lead }, NEAR / 2]]
        : [[hi, 1], [lo, -1]];
      for (const [side, factor] of terms) {
        const d = decks[side.deck]!;
        const k = factor * (across && top[side.trait]! > 0 ? mean / top[side.trait]! : 1);
        for (let i = 0; i < d.cards.length; i++) {
          const f = side.trait * cardCount + d.cards[i]!;
          m.set(f, (m.get(f) ?? 0) + k * d.amounts[i]!);
        }
      }
      const e = [...m].filter(([, v]) => Math.abs(v) > 1e-12);
      return { ids: Int32Array.from(e, (x) => x[0]), vals: Float64Array.from(e, (x) => x[1]) };
    });
    const limit = (k: number) => (conflict ? FORCE * demands[k]!.weight : 1e6);
    const reset = () => {
      G.fill(0);
      for (let k = 0; k < N; k++) {
        y[k] = Math.min(y[k]!, limit(k));
        const { ids, vals } = cols[k]!;
        if (y[k]) for (let i = 0; i < ids.length; i++) G[ids[i]!]! += y[k]! * vals[i]!;
      }
    };
    reset();
    let settled = false;
    let far = 0;
    for (let sweep = 0; sweep < maxSweeps * 2 && !settled; sweep++) {
      if (sweep === maxSweeps) {
        // Still far from an answer that satisfies everything: there is none.
        if (conflict || far < 0.1) break;
        conflict = true;
        reset();
      }
      let worst = 0;
      let biggest = 0;
      for (let k = 0; k < N; k++) {
        const { ids, vals } = cols[k]!;
        const max = limit(k);
        for (let step = 0; step < 12; step++) {
          let g = demands[k]!.equal ? 0 : 1;
          let h = 0;
          for (let i = 0; i < ids.length; i++) {
            const r = G[ids[i]!]! - 1;
            if (r > 0) { g -= (vals[i]! * r) / RIDGE; h += (vals[i]! * vals[i]!) / RIDGE; }
          }
          if (step === 0) worst = Math.max(worst, y[k]! <= 0 ? Math.max(0, g) : y[k]! >= max ? Math.max(0, -g) : Math.abs(g));
          const next = Math.min(max, Math.max(0, y[k]! + (h > 1e-9 ? g / h : Math.sign(g) * 0.5)));
          const t = next - y[k]!;
          if (Math.abs(t) < 1e-8) break;
          y[k] = next;
          for (let i = 0; i < ids.length; i++) G[ids[i]!]! += t * vals[i]!;
          if (Math.abs(g) < 1e-5) break;
        }
        biggest = Math.max(biggest, y[k]!);
      }
      if (!conflict && biggest > FORCE) {
        conflict = true;
        reset();
        continue;
      }
      far = worst;
      settled = worst < 0.002;
    }
    weights = Array.from({ length: traitCount }, (_, t) => {
      const w = new Float64Array(cardCount);
      for (let c = 0; c < cardCount; c++) w[c] = Math.max(0, (G[t * cardCount + c]! - 1) / RIDGE);
      return w;
    });
    raw = weights.map((w) => Float64Array.from(decks, (d) => {
      let s = 0;
      for (let i = 0; i < d.cards.length; i++) s += w[d.cards[i]!]! * d.amounts[i]!;
      return s;
    }));
    const now = Array.from({ length: traitCount }, () => 0);
    for (const p of picks) for (const s of [p.hi, p.lo]) now[s.trait] = Math.max(now[s.trait]!, raw[s.trait]![s.deck]!);
    return now;
  };

  const tried = new Set([lead.join()]);
  for (let round = 0; ; round++) {
    const now = run();
    const leads = now.map((t, i) => {
      if (t <= 1e-9) return -1;
      if (lead[i]! >= 0 && raw[i]![lead[i]!]! >= 0.999 * t) return lead[i]!;
      return picks.flatMap((p) => [p.hi, p.lo]).find((s) => s.trait === i && raw[i]![s.deck]! >= t - 1e-12)!.deck;
    });
    const passed = equals && !tried.has(leads.join());
    if (passed) { lead = leads; tried.add(leads.join()); }
    const moved = now.some((t, i) => Math.abs(t - top[i]!) > 0.01 * Math.max(t, 1e-9));
    if ((!passed && (!cross || !moved)) || round >= (opts.rounds ?? 20)) { top = now; break; }
    // Halfway steps keep the traits' tops from swinging back and forth.
    top = now.map((t, i) => (round > 2 && top[i]! > 0 && t > 0 ? Math.sqrt(t * top[i]!) : t));
  }
  return { weights, raw, top, lead, y, conflict };
}
