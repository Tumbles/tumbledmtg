import type { OrderKey } from "./ast";
import { bitCount, COLOR_ORDER, maskOf, type IndexedCard } from "./index-cards";

function colourKey(c: IndexedCard): number[] {
  const n = bitCount(c.mask);
  const idx = COLOR_ORDER.map((col, i) => (maskOf([col]) & c.mask ? i : -1)).filter((i) => i >= 0);
  // mono, then multicolour (fewer colours first), then colourless last, each in WUBRG order
  return [n === 0 ? 3 : Math.min(n, 2), n, ...idx];
}

function cmpArrays(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? -1) - (b[i] ?? -1);
    if (d) return d;
  }
  return 0;
}

const byName = (a: IndexedCard, b: IndexedCard) => a.nameLc.localeCompare(b.nameLc);

/** TBLD default: nonlands before lands, then mana value, then mono before multicolour before colourless, then WUBRG, then name. */
export function defaultCompare(a: IndexedCard, b: IndexedCard): number {
  return (
    Number(a.isLand) - Number(b.isLand) ||
    a.mv - b.mv ||
    cmpArrays(colourKey(a), colourKey(b)) ||
    byName(a, b)
  );
}

export function comparator(order: OrderKey, dir: "asc" | "desc"): (a: IndexedCard, b: IndexedCard) => number {
  const primary = (a: IndexedCard, b: IndexedCard): number => {
    switch (order) {
      case "name": return byName(a, b);
      case "mv": return a.mv - b.mv;
      case "color": return cmpArrays(colourKey(a), colourKey(b));
      case "rarity": return a.rarityRank - b.rarityRank;
      case "pow": return (a.pow ?? -1) - (b.pow ?? -1);
      case "tou": return (a.tou ?? -1) - (b.tou ?? -1);
      case "default": return 0;
    }
  };
  const sign = dir === "desc" ? -1 : 1;
  // Basic lands come after everything else, whatever the sort or direction.
  return (a, b) => Number(a.isBasic) - Number(b.isBasic) || sign * (primary(a, b) || defaultCompare(a, b));
}
