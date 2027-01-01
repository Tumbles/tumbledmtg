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

/** A deck scores the average of its cards, as if it had 60, so extra cards add nothing by themselves. A smaller list (one still being built) counts its missing cards as 0. */
export const sizeFactor = (cards: number) => 60 / Math.max(60, cards);

/** What is stored for the rest of the site: per trait, the most extreme compared deck's raw score (for 60 cards) and what one copy of each card (current version) adds.
 * `old`: the same by card version ID, for versions that count as a different card than the current one. */
export type TraitResult = Record<string, { top: number; cards: Record<string, number>; old?: Record<string, number> }>;

/** Sent to the deckbuilder: the same with card names, lower-cased. */
export type TraitScores = TraitResult;

/** A main deck's scores, 0 to 1, in the order of TRAITS. `version`: the card version in the list; without it the current one counts. */
export function deckTraits(scores: TraitScores, cards: readonly { name: string; count: number; version?: number | null }[]): number[] {
  const f = sizeFactor(cards.reduce((n, c) => n + c.count, 0));
  return TRAITS.map(({ id }) => {
    const t = scores[id];
    if (!t || t.top <= 0) return 0;
    return Math.min(1, (f * cards.reduce((n, c) => n + c.count * (t.old?.[c.version ?? -1] ?? t.cards[c.name.toLowerCase()] ?? 0), 0)) / t.top);
  });
}
