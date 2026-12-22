import { COLORS, type Color, type SiteCard } from "@tbld/cards";

export interface DeckCharts {
  /** Copies at each cost above 0, from the lowest cost to the highest, with gaps filled in. */
  curve: { cost: number; count: number }[];
  /** Mana symbols of each colour in the deck's costs, in WUBRG order. */
  symbols: number[];
  /** Land copies with each colour as a search colour, in WUBRG order. */
  lands: number[];
}

const symbolsOf = (cost: string) => [...cost.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]!.toUpperCase());

/** X counts as 0; {2/W} counts as 2; every other coloured, hybrid or Phyrexian symbol counts as 1. */
export function costValue(cost: string): number {
  return symbolsOf(cost).reduce((n, s) => n + (/^\d+/.test(s) ? Number.parseInt(s, 10) : s === "X" ? 0 : 1), 0);
}

/** Every cost a card can be cast for: each half of a split card, and a castable back side. */
export function castCosts(card: SiteCard, backCosts: Record<string, string>): string[] {
  const back = backCosts[card.name];
  return [...card.cost.split("//").map((s) => s.trim()), ...(back ? [back] : [])].filter(Boolean);
}

/** Chart numbers for the main deck; the caller passes only its cards. */
export function deckCharts(entries: readonly { card: SiteCard; count: number }[], backCosts: Record<string, string>): DeckCharts {
  const curve = new Map<number, number>();
  const symbols = COLORS.map(() => 0);
  const lands = COLORS.map(() => 0);
  const partial = COLORS.map(() => false);
  const add = (into: number[], c: Color, n: number) => { into[COLORS.indexOf(c)]! += n; };
  for (const { card, count } of entries) {
    for (const cost of castCosts(card, backCosts)) {
      const v = costValue(cost);
      if (v > 0) curve.set(v, (curve.get(v) ?? 0) + count);
      // A hybrid symbol counts for both of its colours.
      for (const s of symbolsOf(cost)) for (const c of COLORS) if (s.split("/").includes(c)) add(symbols, c, count);
    }
    if (card.types.includes("Land")) {
      for (const c of card.colors) {
        add(lands, c, count);
        if (card.colors.length < COLORS.length) partial[COLORS.indexOf(c)] = true;
      }
    }
  }
  const costs = [...curve.keys()];
  const filled = costs.length ? Array.from({ length: Math.max(...costs) }, (_, i) => ({ cost: i + 1, count: curve.get(i + 1) ?? 0 })) : [];
  // A colour that only lands of every colour provide is left out.
  return { curve: filled, symbols, lands: lands.map((n, i) => (partial[i] ? n : 0)) };
}
