/**
 * The card whose art stands for a deck: its keystone card. Groups are the main deck's stacks in page order.
 *
 * Every card in the pool except basic lands is on the admins' Keystone Cards list, in tiers. The list stores only the cards above
 * tier 1 (highest tier first, then in list order); every other card is in tier 1. A deck's keystone card is the main-deck card that
 * has, in this order of importance:
 *  1. the highest tier (so a higher tier beats a lower one whatever the copy counts),
 *  2. the most copies,
 *  3. the higher place on the list; in tier 1, whichever the deck page lists first, a nonbasic land after every other card.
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
  return [...by.values()].sort((a, b) => b.tier - a.tier || b.n - a.n || (a.index >= 0 && b.index >= 0 ? a.index - b.index : Number(a.land) - Number(b.land) || a.seen - b.seen));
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
 * Raises `chosen` by the smallest step that makes it the deck's keystone card, moving no other card. Against the current keystone card R:
 * more copies than R needs R's tier, equal copies R's tier just above R (tier 2 when R is in tier 1, where the order is the deck's), fewer copies one
 * tier above R. A card entering a tier goes to its bottom. Then it checks again: another card already in that tier can still beat it.
 * When `chosen` already is the keystone card it goes to the bottom of tier 2 if it is in the bottom tier, and nothing changes if it is in tier 2 or higher.
 * Returns the new list and null when it is not a pickable card of the deck.
 */
export function raiseToKeystone<T extends { name: string }>(groups: readonly { name: string; cards: readonly T[] }[], kind: (name: string) => CardKind, list: readonly TierEntry[], chosen: string): TierEntry[] | null {
  let cur = [...list];
  for (let step = 0; step < 200; step++) {
    const ranked = rankDeckCards(groups, kind, cur);
    const x = ranked.find((r) => r.name === chosen);
    if (!x) return null;
    const w = ranked[0]!;
    if (w.name === chosen) return w.tier <= 1 ? placeInList(cur, chosen, 2) : cur; // already the keystone card: from the bottom tier it still goes up to tier 2, from tier 2 or higher nothing changes
    if (x.n > w.n) cur = placeInList(cur, chosen, Math.max(w.tier, 2));
    else if (x.n === w.n) {
      if (w.tier <= 1) cur = placeInList(cur, chosen, 2);
      else {
        const without = cur.filter((e) => e.name !== chosen);
        cur = placeInList(cur, chosen, w.tier, without.filter((e) => e.tier === w.tier).findIndex((e) => e.name === w.name));
      }
    } else cur = placeInList(cur, chosen, w.tier + 1);
  }
  return null;
}
