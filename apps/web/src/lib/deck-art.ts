/**
 * The card whose art stands for a deck. Groups are the main deck's stacks in page order.
 *  1. If the main deck has any card on the admins' Keystone Cards list, the keystone card it has the most copies of; among equal
 *     counts, the one higher on the list. (A keystone card counts wherever it is, a land included.)
 *  2. Otherwise the non-land card with the most copies; among equal counts, the one the deck page lists first. A group named
 *     "Lands…" is skipped.
 * Keep the rule in this one place: every page that shows deck art calls it.
 */
export function deckArtCard<T extends { name: string }>(
  groups: readonly { name: string; cards: readonly T[] }[],
  isLand: (name: string) => boolean,
  keystone: readonly string[] = [],
): T | null {
  const key = new Map(keystone.map((n, i) => [n.toLowerCase(), i]));
  const ks = new Map<string, { card: T; n: number; rank: number }>();
  const seen = new Map<string, { card: T; n: number }>();
  for (const g of groups) {
    const landGroup = /^lands/i.test(g.name);
    for (const c of g.cards) {
      const rank = key.get(c.name.toLowerCase());
      if (rank !== undefined) {
        const s = ks.get(c.name);
        if (s) s.n++;
        else ks.set(c.name, { card: c, n: 1, rank });
      }
      if (landGroup || isLand(c.name)) continue;
      const s = seen.get(c.name);
      if (s) s.n++;
      else seen.set(c.name, { card: c, n: 1 });
    }
  }
  let bestKey: { card: T; n: number; rank: number } | null = null;
  for (const s of ks.values()) if (!bestKey || s.n > bestKey.n || (s.n === bestKey.n && s.rank < bestKey.rank)) bestKey = s;
  if (bestKey) return bestKey.card;
  let best: { card: T; n: number } | null = null;
  for (const s of seen.values()) if (!best || s.n > best.n) best = s;
  return best?.card ?? null;
}
