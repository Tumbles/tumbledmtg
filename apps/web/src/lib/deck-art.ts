/**
 * The card whose art stands for a deck: the non-land card with the most copies in the main deck; among equal counts, the one the
 * deck page lists first (its stack order). Groups are the main deck's stacks in page order; a group named "Lands…" is skipped.
 * Keep the rule in this one place: the tournament page (and any later page that shows deck art) calls it.
 */
export function deckArtCard<T extends { name: string }>(groups: readonly { name: string; cards: readonly T[] }[], isLand: (name: string) => boolean): T | null {
  const seen = new Map<string, { card: T; n: number }>();
  for (const g of groups) {
    if (/^lands/i.test(g.name)) continue;
    for (const c of g.cards) {
      if (isLand(c.name)) continue;
      const s = seen.get(c.name);
      if (s) s.n++;
      else seen.set(c.name, { card: c, n: 1 });
    }
  }
  let best: { card: T; n: number } | null = null;
  for (const s of seen.values()) if (!best || s.n > best.n) best = s;
  return best?.card ?? null;
}
