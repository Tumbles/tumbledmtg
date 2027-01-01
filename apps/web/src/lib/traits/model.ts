import type { Rules } from "@tbld/cards/changes";
import { scaled, type Floor, type Solution, type SolverDeck, type SolverPick } from "./solver";
import { CORE_SUM, SIDE_FACTOR, sizeFactor, starWeight, TRAITS, type TraitResult } from "./list";

export interface VersionInfo {
  card: number;
  no: number;
  /** The earliest loaded version that differs from this one only in wording or picture. */
  cls: number;
  name: string;
  cost: string;
  pic: string | null;
  pic2: string | null;
  /** Rules of the back face, to tell whether two versions differ there; "" without one. */
  back: string;
  /** What the card does, only for cards with versions that differ in it. */
  rules?: Rules;
  land: boolean;
  from: string;
}

export interface TraitDeck {
  version: number;
  id: string;
  name: string;
  by: string;
  /** Can be asked about. False for a list with the same cards as another, or one that is no longer public. */
  pool: boolean;
  /** Follows the format's rules with today's cards. */
  legal: boolean;
  /** Stars of this list, or of the most starred public one with the same cards. */
  stars: number;
  /** Cards in the main deck, including any without a known version. */
  size: number;
  /** The main deck: card version ID and copies. */
  cards: [version: number, count: number][];
  /** The same for the sideboard. */
  side: [version: number, count: number][];
}

export interface Side {
  trait: string;
  deck: number;
}

export interface Pick {
  id: number;
  weight: number;
  hi: Side;
  lo: Side;
  /** "=": the two should be within 5 points of each other, and which is `hi` means nothing. */
  equal: boolean;
}

export interface VersionLink {
  a: number;
  b: number;
  same: boolean;
}

export interface TraitData {
  decks: TraitDeck[];
  versions: Record<number, VersionInfo>;
  /** Current version of each card. */
  latest: Record<number, number>;
  /** Cards that aren't in the current card pool. */
  gone: number[];
  picks: Pick[];
  links: VersionLink[];
  /** Deck versions left out of the questions and the scores. */
  excluded: number[];
}

type Versions = TraitData["versions"];

/** The comparisons that count: none that involve an excluded deck. */
export const activePicks = (data: { picks: Pick[]; excluded: number[] }) =>
  data.picks.filter((p) => !data.excluded.includes(p.hi.deck) && !data.excluded.includes(p.lo.deck));

/** Identifies the answers a result was worked out from, so an old browser tab can't overwrite newer scores. The number goes up when the calculation itself or what is stored changes. */
export const answersKey = (d: { picks: { id: number }[]; links: VersionLink[]; excluded: number[] }) =>
  JSON.stringify([14, d.picks.map((p) => p.id), d.links.map((l) => [Math.min(l.a, l.b), Math.max(l.a, l.b), l.same].join()).sort(), [...d.excluded].sort((a, b) => a - b)]);

/** Classes answered "same" joined together, and the pairs of those answered "different". */
function joined(versions: Versions, links: readonly VersionLink[]) {
  const parent = new Map<number, number>();
  const find = (c: number): number => {
    const p = parent.get(c) ?? c;
    return p === c ? c : find(p);
  };
  const known = links.filter((l) => versions[l.a] && versions[l.b]).map((l) => ({ a: versions[l.a]!.cls, b: versions[l.b]!.cls, same: l.same }));
  for (const l of known) if (l.same) {
    const [x, y] = [find(l.a), find(l.b)];
    if (x !== y) parent.set(Math.max(x, y), Math.min(x, y));
  }
  const apart = new Set(known.filter((l) => !l.same).flatMap((l) => [`${find(l.a)}:${find(l.b)}`, `${find(l.b)}:${find(l.a)}`]));
  return { find, apart };
}

/** The scoring card each version belongs to. Versions count as the same card unless they were answered to be different. */
export function groupVersions(versions: Versions, links: readonly VersionLink[]): Map<number, number> {
  const { find, apart } = joined(versions, links);
  const byCard = new Map<number, number[]>();
  for (const id of Object.keys(versions).map(Number).sort((a, b) => versions[a]!.no - versions[b]!.no)) {
    const root = find(versions[id]!.cls);
    const list = byCard.get(versions[id]!.card) ?? [];
    if (!list.includes(root)) list.push(root);
    byCard.set(versions[id]!.card, list);
  }
  const groupOf = new Map<number, number>();
  let next = 0;
  for (const roots of byCard.values()) {
    const groups: { id: number; roots: number[] }[] = [];
    for (const r of roots) {
      const g = [...groups].reverse().find((x) => x.roots.every((o) => !apart.has(`${o}:${r}`)));
      if (g) g.roots.push(r);
      else groups.push({ id: next++, roots: [r] });
      groupOf.set(r, (g ?? groups.at(-1)!).id);
    }
  }
  return new Map(Object.keys(versions).map(Number).map((id) => [id, groupOf.get(find(versions[id]!.cls))!]));
}

/** The scoring cards that stand for a card in today's pool as it is now. Every other one is old. */
export function currentGroups(data: { latest: TraitData["latest"]; gone: number[] }, groups: Map<number, number>): Set<number> {
  const gone = new Set(data.gone);
  return new Set(Object.entries(data.latest).flatMap(([card, version]) => (gone.has(Number(card)) ? [] : [groups.get(version)!])));
}

/** Two versions of one card whose answer isn't known yet. Each has been in a compared deck, or is the current version of a card that has.
 * `scores` tells whether a version's card has a score: with none, the answer would change nothing yet, so it isn't asked. */
export function versionQuestion(data: TraitData, scores: (version: number) => boolean = () => true): { a: number; b: number } | null {
  const { versions } = data;
  const { find, apart } = joined(versions, data.links);
  const compared = new Set(activePicks(data).flatMap((p) => [p.hi.deck, p.lo.deck]));
  const seen = new Map<number, Map<number, number>>();
  for (const d of data.decks) if (compared.has(d.version)) for (const [v] of [...d.cards, ...d.side]) {
    const info = versions[v]!;
    const roots = seen.get(info.card) ?? new Map<number, number>();
    const r = find(info.cls);
    if (!roots.has(r)) roots.set(r, v);
    seen.set(info.card, roots);
  }
  const gone = new Set(data.gone);
  for (const [card, roots] of seen) {
    const now = data.latest[card];
    if (now !== undefined && !gone.has(card) && !roots.has(find(versions[now]!.cls))) roots.set(find(versions[now]!.cls), now);
    const all = [...roots].sort((x, y) => versions[x[1]]!.no - versions[y[1]]!.no);
    for (let i = 0; i < all.length; i++) for (let k = i + 1; k < all.length; k++) {
      if (!apart.has(`${all[i]![0]}:${all[k]![0]}`) && (scores(all[i]![1]) || scores(all[k]![1]))) return { a: all[i]![1], b: all[k]![1] };
    }
  }
  return null;
}

export interface Model {
  decks: SolverDeck[];
  /** Twice the number of cards in `groups`: a card in the sideboard is a different scoring card from the same one in the main deck. */
  cardCount: number;
  /** Copies that count as one full unit of each scoring card: 4, or more for cards decks play more of. */
  scale: Float64Array;
  groups: Map<number, number>;
  pool: number[];
  /** Per deck: legal in its format today. */
  legal: boolean[];
  /** Per deck: has at least one star. */
  starred: boolean[];
  picks: SolverPick[];
  floor: Floor;
}

/** The scoring card that stands for a card version in the main deck or in the sideboard. */
export const scoringCard = (model: { groups: Map<number, number>; cardCount: number }, version: number, side: boolean) => model.groups.get(version)! + (side ? model.cardCount / 2 : 0);

export const traitIndex = (id: string) => TRAITS.findIndex((t) => t.id === id);

export function buildModel(data: TraitData): Model {
  const groups = groupVersions(data.versions, data.links);
  const cardCount = 2 * (Math.max(-1, ...groups.values()) + 1);
  const scale = new Float64Array(cardCount).fill(4);
  const counts = data.decks.map((d) => {
    const m = new Map<number, number>();
    for (const [cards, side] of [[d.cards, false], [d.side, true]] as const) for (const [v, n] of cards) {
      const c = scoringCard({ groups, cardCount }, v, side);
      m.set(c, (m.get(c) ?? 0) + n);
    }
    if (!data.excluded.includes(d.version)) for (const [g, n] of m) scale[g] = Math.max(scale[g]!, n);
    return m;
  });
  const at = new Map(data.decks.map((d, i) => [d.version, i]));
  // A comparison of two traits involves one deck, which counts once.
  const stars = (p: Pick) => [...new Set([p.hi.deck, p.lo.deck])].reduce((n, v) => n + (data.decks[at.get(v) ?? -1]?.stars ?? 0), 0);
  const side = (s: Pick["hi"]) => ({ trait: traitIndex(s.trait), deck: at.get(s.deck) ?? -1 });
  const picks = activePicks(data).map((p) => ({ weight: p.weight * starWeight(stars(p)), hi: side(p.hi), lo: side(p.lo), equal: p.equal }))
    .filter((p) => [p.hi, p.lo].every((s) => s.trait >= 0 && s.deck >= 0));
  const core = TRAITS.flatMap((t, i) => (t.color ? [i] : []));
  return {
    decks: counts.map((m, i) => ({ cards: Int32Array.from(m.keys()), amounts: Float64Array.from([...m], ([g, n]) => (n * (g < cardCount / 2 ? sizeFactor(data.decks[i]!.size) : SIDE_FACTOR)) / scale[g]!) })),
    cardCount, scale, groups,
    // Lists with the same cards score the same, so one of them is enough.
    floor: {
      decks: [...new Map(data.decks.flatMap((d, i) => (data.excluded.includes(d.version) || !d.cards.length ? [] : [[JSON.stringify([...counts[i]!].sort((a, b) => a[0] - b[0])), i] as const]))).values()],
      traits: core,
      least: CORE_SUM / 100,
    },
    legal: data.decks.map((d) => d.legal),
    starred: data.decks.map((d) => d.stars > 0),
    pool: data.decks.flatMap((d, i) => (d.pool && !data.excluded.includes(d.version) ? [i] : [])),
    picks,
  };
}

/** Every scoring card's score for a trait, 0 to 1, in the order of `scoringCard`. The strongest one, in the main deck or the sideboard, is at 1, measured per copy. */
export function cardScores(model: Model, s: Solution, trait: number): number[] {
  const each = Array.from(s.weights[trait]!, (x, g) => x / model.scale[g]!);
  const most = Math.max(0, ...each);
  return each.map((x) => scaled(x, most));
}

/** From this score up, a card's versions are asked about. Most cards score a little, and asking about all of those would take over a hundred questions. */
const ASK_FROM = 5;

/** Cards (as in `groups`) that score enough for some trait, in the main deck or the sideboard, to ask about their versions. */
export function scoringGroups(model: Model, s: Solution): Set<number> {
  return new Set(s.weights.flatMap((_, t) => cardScores(model, s, t).flatMap((x, g) => (Math.round(100 * x) >= ASK_FROM ? [g % (model.cardCount / 2)] : []))));
}

/** What the rest of the site needs: per trait, what one copy of each card's current version adds, and of each older version that counts as a different card. Separately for the main deck and the sideboard. */
export function toResult(data: TraitData, model: Model, s: Solution): TraitResult {
  return Object.fromEntries(TRAITS.map((t, i) => {
    const adds = (version: number, side: boolean) => {
      const c = scoringCard(model, version, side);
      return s.weights[i]![c]! / model.scale[c]!;
    };
    const now = (side: boolean) => Object.fromEntries(Object.entries(data.latest).map(([card, version]) => [card, adds(version, side)] as const).filter(([, v]) => v > 1e-9));
    const old = (side: boolean) => Object.fromEntries(Object.entries(data.versions).flatMap(([id, { card }]) => {
      const latest = data.latest[card];
      return latest === undefined || model.groups.get(Number(id)) === model.groups.get(latest) ? [] : [[id, adds(Number(id), side)]];
    }));
    return [t.id, { top: s.top[i]!, cards: now(false), old: old(false), side: now(true), oldSide: old(true) }];
  }));
}
