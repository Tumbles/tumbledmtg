/** The traits, exactly as Brett decided them. `color`: the traits of the relative pie, which can also be compared with each other. */
export const TRAITS = [
  { id: "combo", name: "Combo", color: "#9a5fd0" },
  { id: "aggro", name: "Aggro", color: "#ef8a34" },
  { id: "control", name: "Control", color: "#3d6fe0" },
  { id: "midrange", name: "Midrange", color: "#2f8f4e" },
  { id: "theme", name: "Theme", color: null },
] as const;
export const WEIGHTS = [10, 2, 1, 0.1] as const;
/** The least every deck's scores for the core traits (those with a `color`) should sum to; as strong as a 1x comparison. */
export const CORE_SUM = 22;
/** The weight every "=" has. */
export const EQUAL_WEIGHT = 0.1;
/** What a comparison's weight is multiplied by, for the stars of the decks in it added together. */
export const starWeight = (stars: number) => 1 + stars / 2;
export const isTrait = (id: unknown): id is string => TRAITS.some((t) => t.id === id);
export const isCrossTrait = (id: unknown) => TRAITS.some((t) => t.id === id && t.color);

/** A main deck scores the average of its cards, as if it had 60, so extra cards add nothing by themselves. A smaller list (one still being built) counts its missing cards as 0.
 * What the sideboard's cards add comes on top of that, times SIDE_FACTOR. */
export const sizeFactor = (cards: number) => 60 / Math.max(60, cards);
/** How much a copy in the sideboard adds to its deck's score, next to one in the main deck with the same card score. */
export const SIDE_FACTOR = 1 / 3;

/** What is stored for the rest of the site: per trait, the most extreme compared deck's raw score (for 60 cards) and what one copy of each card (current version) adds.
 * `old`: the same by card version ID, for versions that count as a different card than the current one.
 * `side` and `oldSide`: the same for copies in the sideboard, where a card scores as a different card. */
export type TraitResult = Record<string, { top: number; cards: Record<string, number>; old?: Record<string, number>; side?: Record<string, number>; oldSide?: Record<string, number> }>;

/** Sent to the deckbuilder: the same with card names, lower-cased. */
export type TraitScores = TraitResult;

/** A deck's scores, 0 to 1, in the order of TRAITS. `version`: the card version in the list; without it the current one counts. `side`: in the sideboard. */
export function deckTraits(scores: TraitScores, cards: readonly { name: string; count: number; version?: number | null; side?: boolean }[]): number[] {
  const f = sizeFactor(cards.reduce((n, c) => n + (c.side ? 0 : c.count), 0));
  return TRAITS.map(({ id }) => {
    const t = scores[id];
    if (!t || t.top <= 0) return 0;
    const one = (c: (typeof cards)[number]) => (c.side ? t.oldSide : t.old)?.[c.version ?? -1] ?? (c.side ? t.side : t.cards)?.[c.name.toLowerCase()] ?? 0;
    return Math.min(1, cards.reduce((n, c) => n + (c.side ? SIDE_FACTOR : f) * c.count * one(c), 0) / t.top);
  });
}

/** What a card's current version adds to a trait in the main deck and in the sideboard together, which cards are sorted by. Only for comparing cards: it isn't on the 0 to 100 scale. */
export const cardTrait = (scores: TraitScores, trait: string, name: string): number => {
  const t = scores[trait];
  const key = name.toLowerCase();
  return (t?.cards[key] ?? 0) + (t?.side?.[key] ?? 0);
};

/** A card's current version on the 0 to 100 scale of the scores list: [main deck, sideboard]. The strongest card in the trait, in the main deck or the sideboard, is 100. */
export const cardScore100 = (scores: TraitScores, trait: string, name: string): [number, number] => {
  const t = scores[trait];
  if (!t) return [0, 0];
  const most = Math.max(0, ...[t.cards, t.side, t.old, t.oldSide].flatMap((x) => Object.values(x ?? {})));
  const key = name.toLowerCase();
  const at = (x: Record<string, number> | undefined) => (most > 1e-9 ? Math.min(100, Math.round((100 * (x?.[key] ?? 0)) / most)) : 0);
  return [at(t.cards), at(t.side)];
};
