/**
 * Works out how much each card adds to each trait from Brett's comparisons.
 *
 * A deck's raw score for a trait is the sum of what its main-deck cards add, averaged over the deck's size; a card never
 * takes anything away. Each comparison asks for a gap of 1 between two raw scores. Among all answers that satisfy the
 * comparisons, the solver takes the one with the least weight on cards, counting heavy use of one card for more than the same
 * weight spread over several (RIDGE). So cards that explain a comparison equally well share it. Raw scores are then divided
 * by the most extreme compared deck's, so the size of the gap has no meaning of its own.
 *
 * An "=" comparison asks for two displayed scores at most 5 points apart, which is a 20th of the most extreme compared
 * deck's raw score. The other comparisons are solved first, to find which decks are most extreme and by how much. Those decks
 * then stay on top, and all of them rise together only as far as the "=" comparisons can't be met otherwise. Without this, the
 * cheapest way to bring many decks closer together would be to raise a single one far above all others.
 *
 * Raw scores are larger in a trait with more comparisons. So that a displayed point costs the same in every trait, a trait's costs
 * are divided by the height of its most extreme deck.
 *
 * A card that scores for one core trait costs more in the others (`solvePressed`), so it carries several only if the
 * comparisons call for it.
 *
 * A trait in which no deck was ever answered to be higher than another has no most extreme deck. The average height of the other traits' most
 * extreme decks stands in for it.
 *
 * Every deck's displayed scores for the core traits should also sum to at least `Floor.least`, a rule as strong as a 1x comparison.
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

/** The rule that each of these decks' displayed scores for these traits sum to at least `least` (0 to 1 is one full score). */
export interface Floor {
  decks: readonly number[];
  traits: readonly number[];
  least: number;
}

/** What solves that differ only in their last comparison share, filled by the first of them. For solves of one round from the same start. */
export interface Shared { cols?: { ids: Int32Array; vals: Float64Array }[] }

type Start = Pick<Solution, "y" | "top" | "conflict">;

export interface Solution {
  /** What a full `scale` of each card adds, per trait. */
  weights: Float64Array[];
  /** Raw score per trait and deck. */
  raw: Float64Array[];
  /** Raw score of the most extreme compared deck, per trait, or what stands in for it. */
  top: number[];
  /** Per trait, the most extreme decks by every comparison except "=", and their raw score. */
  base: { decks: number[]; top: number }[];
  /** What each card costs per trait, if `solvePressed` changed that; then the extra height of each trait. */
  costs?: Float64Array;
  /** Where the solve without "=" ended, to start the next one from. */
  first?: Start;
  /** Dual values, to start the next solve from. */
  y: Float64Array;
  /** The comparisons can't all be satisfied, so weights were used. */
  conflict: boolean;
}

/** How far apart two "=" sides may be, on the 0 to 1 scale. */
export const NEAR = 0.05;
/** What raising the most extreme decks by 1 costs, on top of the cards it takes. A card costs 1. */
const STRETCH = 5;
/** What makes weight spread out: 0.1 left it on few cards, which predicted Brett's own comparisons less well (70% against 75%). */
const RIDGE = 5;
/** How hard a 1x comparison can pull once the comparisons conflict. Reaching it is also the sign that they do,
 * so it must be far above what comparisons that can all be met ever need, which grows with RIDGE. */
const FORCE = 3000 * RIDGE;

/** Displayed score, 0 to 1. */
export const scaled = (raw: number, top: number) => (top > 1e-9 ? Math.min(1, Math.max(0, raw / top)) : 0);

export function solve(decks: readonly SolverDeck[], cardCount: number, traitCount: number, picks: readonly SolverPick[], opts: { start?: Float64Array; top?: number[]; base?: Solution["base"]; sweeps?: number; rounds?: number; conflict?: boolean; costs?: Float64Array; first?: Start; floor?: Floor; shared?: Shared } = {}): Solution {
  const equals = picks.some((p) => p.equal);
  const ranked = Array.from({ length: traitCount }, (_, t) => picks.some((p) => !p.equal && p.hi.trait === t && p.lo.trait === t));
  let base = opts.base ?? [];
  let ended = opts.first;
  if (equals && !base.length) {
    const first = solve(decks, cardCount, traitCount, picks.filter((p) => !p.equal), { floor: opts.floor, costs: opts.costs, start: opts.first?.y, top: opts.first?.top, conflict: opts.first?.conflict });
    ended = { y: first.y, top: first.top, conflict: first.conflict };
    base = first.top.map((top, t) => ({
      top: ranked[t] ? top : 0,
      decks: ranked[t] && top > 1e-9 ? [...new Set(picks.flatMap((p) => (p.equal ? [] : [p.hi, p.lo])).filter((x) => x.trait === t && first.raw[t]![x.deck]! >= 0.99 * top).map((x) => x.deck))].sort((x, y) => x - y) : [],
    }));
  }
  type Side = SolverPick["hi"];
  /** Each demand: the sum of its terms is at least `least`. `stretch`: how many times its trait's extra height counts. */
  type Demand = { weight: number; terms: [side: Side, factor: number][]; across: boolean; least: number; near: boolean; stretch: [trait: number, factor: number] | null; floor?: boolean };
  const floors = opts.floor?.decks.length ?? 0;
  const demands: Demand[] = (opts.floor?.decks ?? []).map((deck) => ({ weight: 1, terms: opts.floor!.traits.map((trait) => [{ trait, deck }, 1]), across: true, least: 0, near: false, stretch: null, floor: true }));
  if (equals) demands.push(...base.flatMap((x, trait) => x.decks.map((deck): Demand => ({ weight: 1, terms: [[{ trait, deck }, 1]], across: false, least: 0.99 * x.top, near: false, stretch: [trait, -1] }))));
  for (const p of picks) {
    const across = p.hi.trait !== p.lo.trait;
    if (!p.equal) demands.push({ weight: p.weight, terms: [[p.hi, 1], [p.lo, -1]], across, least: 1, near: false, stretch: null });
    // Two demands: neither side more than NEAR above the other. Until both traits have a most extreme deck there is nothing to measure by.
    else for (const [x, y] of [[p.hi, p.lo], [p.lo, p.hi]] as const) {
      const known = base[x.trait]!.top > 1e-9 && base[y.trait]!.top > 1e-9;
      demands.push({ weight: p.weight, terms: known ? [[y, 1], [x, -1]] : [], across, least: known ? -NEAR * base[x.trait]!.top : 0, near: true, stretch: known && !across ? [x.trait, NEAR] : null });
    }
  }
  const N = demands.length;
  const own = N - picks.reduce((n, p) => n + (p.equal ? 2 : 1), 0);
  const y = new Float64Array(N);
  // With `first`, the most extreme decks may have changed, so only the comparisons' own values carry over.
  if (opts.start) {
    y.set(opts.start.subarray(0, floors));
    y.set(opts.first ? opts.start.subarray(opts.start.length - (N - own)) : opts.start.subarray(floors, N), opts.first ? own : floors);
  }
  let top = opts.top ? [...opts.top] : Array.from({ length: traitCount }, () => 0);
  const cross = floors > 0 || picks.some((p) => p.hi.trait !== p.lo.trait);
  const maxSweeps = opts.sweeps ?? 4000;
  const G = new Float64Array((cardCount + 1) * traitCount);
  /** The last entries aren't cards: how far each trait's most extreme decks are raised. */
  const extra = cardCount * traitCount;
  const costs = new Float64Array(G.length).fill(1).fill(STRETCH, extra);
  if (opts.costs) costs.set(opts.costs);
  let conflict = opts.conflict ?? false;
  let raw: Float64Array[] = [];
  let weights: Float64Array[] = [];

  const run = (maxSweeps: number) => {
    // Traits compared with each other are measured against their own tops.
    const known = top.filter((t) => t > 0);
    const mean = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1;
    const level = top.map((t) => (cross && t > 0 ? mean / t : 1));
    const traitOf = (f: number) => (f >= extra ? f - extra : Math.floor(f / cardCount));
    const cost = costs.map((c, f) => c * level[traitOf(f)]!);
    const ridge = Float64Array.from(costs, (_, f) => RIDGE * level[traitOf(f)]!);
    const least = demands.map((d) => (d.floor ? opts.floor!.least * mean : d.across && d.near ? -NEAR * mean : d.least));
    const ready = opts.shared?.cols ?? [];
    const cols = demands.map(({ terms, across, stretch }, k) => {
      if (ready[k]) return ready[k]!;
      const m = new Map<number, number>();
      for (const [side, factor] of terms) {
        const d = decks[side.deck]!;
        const k = factor * (across && top[side.trait]! > 0 ? mean / top[side.trait]! : 1);
        for (let i = 0; i < d.cards.length; i++) {
          const f = side.trait * cardCount + d.cards[i]!;
          m.set(f, (m.get(f) ?? 0) + k * d.amounts[i]!);
        }
      }
      if (stretch) m.set(extra + stretch[0], stretch[1]);
      const e = [...m].filter(([, v]) => Math.abs(v) > 1e-12);
      return { ids: Int32Array.from(e, (x) => x[0]), vals: Float64Array.from(e, (x) => x[1]) };
    });
    if (opts.shared && !opts.shared.cols) opts.shared.cols = cols.slice(0, N - (picks[picks.length - 1]?.equal ? 2 : 1));
    const limit = (k: number) => (conflict ? FORCE * demands[k]!.weight * (demands[k]!.across || !demands[k]!.terms.length ? 1 : level[demands[k]!.terms[0]![0].trait]!) : 1e6);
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
          let g = least[k]!;
          let h = 0;
          for (let i = 0; i < ids.length; i++) {
            const r = G[ids[i]!]! - cost[ids[i]!]!;
            const s = ridge[ids[i]!]!;
            if (r > 0) { g -= (vals[i]! * r) / s; h += (vals[i]! * vals[i]!) / s; }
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
      for (let c = 0; c < cardCount; c++) w[c] = Math.max(0, (G[t * cardCount + c]! - cost[t * cardCount + c]!) / ridge[t * cardCount + c]!);
      return w;
    });
    raw = weights.map((w) => Float64Array.from(decks, (d) => {
      let s = 0;
      for (let i = 0; i < d.cards.length; i++) s += w[d.cards[i]!]! * d.amounts[i]!;
      return s;
    }));
    const now = Array.from({ length: traitCount }, () => 0);
    for (const p of picks) for (const s of [p.hi, p.lo]) if (ranked[s.trait]) now[s.trait] = Math.max(now[s.trait]!, raw[s.trait]![s.deck]!);
    return now;
  };

  for (let round = 0; ; round++) {
    // Later rounds only follow small changes of the tops, so they needn't settle completely each time.
    const now = run(round ? Math.min(500, maxSweeps) : maxSweeps);
    const moved = now.some((t, i) => Math.abs(t - top[i]!) > 0.01 * Math.max(t, 1e-9));
    if (!cross || !moved || round >= (opts.rounds ?? 20)) { top = now; break; }
    // Halfway steps keep the traits' tops from swinging back and forth.
    top = now.map((t, i) => (round > 2 && top[i]! > 0 && t > 0 ? Math.sqrt(t * top[i]!) : t));
  }
  if (floors) {
    const known = top.filter((t) => t > 0);
    const mean = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1;
    top = top.map((t, i) => (ranked[i] ? t : mean));
  }
  return { weights, raw, top, base, y, conflict, costs: opts.costs, first: ended };
}

/** How much more a card costs in a core trait for scoring 100 in another one. At 8, about half as many cards score 20 or more in two core traits as at 0.25, and hidden answers are predicted as well. */
export const PRESSURE = 8;

/**
 * Solves from scratch with pressure against one card scoring for several of the given traits: what a card costs in one
 * grows with its scores in the others. Those scores depend on the costs in turn, so this goes back and forth a few times.
 * `scale`: copies that count as one full unit of each card; scores are per copy.
 */
export function solvePressed(decks: readonly SolverDeck[], cardCount: number, traitCount: number, picks: readonly SolverPick[], traits: readonly number[], scale: ArrayLike<number>, pressure = PRESSURE, floor?: Floor): Solution {
  const cardScores = (s: Solution) => traits.map((t) => {
    const each = Float64Array.from(s.weights[t]!, (w, c) => w / scale[c]!);
    const most = each.reduce((a, b) => Math.max(a, b), 0);
    return each.map((x) => scaled(x, most));
  });
  let s = solve(decks, cardCount, traitCount, picks, { floor });
  let scores = cardScores(s);
  for (let round = 0; round < 5; round++) {
    const costs = new Float64Array((cardCount + 1) * traitCount).fill(1).fill(STRETCH, cardCount * traitCount);
    traits.forEach((t, i) => {
      for (let c = 0; c < cardCount; c++) costs[t * cardCount + c] = 1 + pressure * scores.reduce((sum, x, k) => sum + (k === i ? 0 : x[c]!), 0);
    });
    s = solve(decks, cardCount, traitCount, picks, { floor, costs, first: s.first, start: s.y, top: s.top, conflict: s.conflict });
    const now = cardScores(s);
    // Halfway steps keep a card from swinging between two traits.
    scores = scores.map((x, i) => x.map((v, c) => (v + now[i]![c]!) / 2));
  }
  return s;
}
