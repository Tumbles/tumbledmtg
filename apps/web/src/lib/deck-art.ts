/**
 * The card whose art stands for a deck: its keystone card. Groups are the main deck's stacks in page order.
 *
 * Every card in the pool except basic lands is on the admins' Keystone Cards list, in tiers. The list stores only the cards above
 * tier 1 (highest tier first, then in list order); every other card is in tier 1. A card's score is its main-deck copies plus its
 * tier number, so each tier is worth one extra copy (3 copies in tier 1 score 4, and so do 2 copies in tier 2). The keystone card is
 * the main-deck card with the highest score. Equal scores go to the card higher on the list: the higher tier, then the higher place
 * within the tier; in tier 1, whichever the deck page lists first, a nonbasic land after every other card.
 * Basic lands are never picked: a main deck of nothing else has no keystone card. Keep the rule in this one place.
 */
export interface TierEntry { name: string; tier: number }
/** "basic": never picked; "land": a nonbasic land (it loses ties in tier 1); "other". */
export type CardKind = "basic" | "land" | "other";

export interface Ranked<T> { card: T; name: string; n: number; tier: number; /** Place on the list, or -1 in tier 1. */ index: number; land: boolean; seen: number }

/** The deck's pickable cards, the keystone card first. */
export function rankDeckCards<T extends { name: string }>(groups: readonly { name: string; cards: readonly T[] }[], kind: (name: string) => CardKind, list: readonly TierEntry[] = []): Ranked<T>[] {
  const at = new Map(list.map((e, i) => [e.name.toLowerCase(), i]));
  const by = new Map<string, Ranked<T>>();
  for (const g of groups) {
    for (const c of g.cards) {
      const k = kind(c.name);
      if (k === "basic") continue;
      const s = by.get(c.name);
      if (s) { s.n++; continue; }
      const i = at.get(c.name.toLowerCase()) ?? -1;
      by.set(c.name, { card: c, name: c.name, n: 1, tier: i < 0 ? 1 : list[i]!.tier, index: i, land: k === "land", seen: by.size });
    }
  }
  return [...by.values()].sort((a, b) => b.n + b.tier - (a.n + a.tier) || b.tier - a.tier || (a.index >= 0 && b.index >= 0 ? a.index - b.index : Number(a.land) - Number(b.land) || a.seen - b.seen));
}

export function deckArtCard<T extends { name: string }>(groups: readonly { name: string; cards: readonly T[] }[], kind: (name: string) => CardKind, list: readonly TierEntry[] = []): T | null {
  return rankDeckCards(groups, kind, list)[0]?.card ?? null;
}

/** Puts a card into `tier` at `index` among that tier's cards (the end when omitted); tier 1 takes it off the list. Nothing else moves. */
export function placeInList(list: readonly TierEntry[], name: string, tier: number, index?: number): TierEntry[] {
  const rest = list.filter((e) => e.name !== name);
  if (tier <= 1) return rest;
  const inTier = rest.flatMap((e, i) => (e.tier === tier ? [i] : []));
  let at: number;
  if (!inTier.length) at = rest.findIndex((e) => e.tier < tier) < 0 ? rest.length : rest.findIndex((e) => e.tier < tier);
  else if (index === undefined || index >= inTier.length) at = inTier[inTier.length - 1]! + 1;
  else at = inTier[Math.max(0, index)]!;
  return [...rest.slice(0, at), { name, tier }, ...rest.slice(at)];
}

/** Where "Tier ▼" puts a card that is in `tier`: the top of the tier below (the bottom tier has no order, so there it is just "off the list"). Raising a tier, by contrast, enters at the bottom of the tier above. */
export const lowerPlace = (tier: number): { tier: number; index: number } => ({ tier: Math.max(1, tier - 1), index: 0 });

/**
 * Raises `chosen` by the smallest step that makes it the deck's keystone card, moving no other card: the lowest tier that can do it
 * (from tier 2 up, never lower than its own tier), and within that tier the lowest place on the list that wins (the bottom if that is enough).
 * When `chosen` already is the keystone card it goes to the bottom of tier 2 if it is in the bottom tier, and nothing changes if it is in
 * tier 2 or higher. Returns the new list, and null when it is not a pickable card of the deck (or no tier up to 99 is enough).
 */
export function raiseToKeystone<T extends { name: string }>(groups: readonly { name: string; cards: readonly T[] }[], kind: (name: string) => CardKind, list: readonly TierEntry[], chosen: string): TierEntry[] | null {
  const ranked = rankDeckCards(groups, kind, list);
  const x = ranked.find((r) => r.name === chosen);
  if (!x) return null;
  const wins = (l: readonly TierEntry[]) => rankDeckCards(groups, kind, l)[0]?.name === chosen;
  if (ranked[0]!.name === chosen) return x.tier <= 1 ? placeInList(list, chosen, 2) : [...list];
  const others = list.filter((e) => e.name !== chosen);
  for (let tier = Math.max(2, x.tier); tier <= 99; tier++) {
    const size = others.filter((e) => e.tier === tier).length;
    for (let at = size; at >= 0; at--) {
      const next = placeInList(list, chosen, tier, at === size ? undefined : at);
      if (wins(next)) return next;
    }
  }
  return null;
}
