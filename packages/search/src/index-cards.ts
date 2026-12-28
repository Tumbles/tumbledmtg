import type { Color, SiteCard } from "@tbld/cards";

const BIT: Record<Color, number> = { W: 1, U: 2, B: 4, R: 8, G: 16 };
export const COLOR_ORDER: readonly Color[] = ["W", "U", "B", "R", "G"];

export const RARITIES = ["common", "uncommon", "rare", "mythic"] as const;
const RARITY_ALIAS: Record<string, string> = { c: "common", u: "uncommon", r: "rare", m: "mythic" };

export function normRarity(r: string): string {
  const x = r.trim().toLowerCase();
  return RARITY_ALIAS[x] ?? x;
}

export function maskOf(colors: readonly Color[]): number {
  return colors.reduce((m, c) => m | BIT[c], 0);
}

export function bitCount(m: number): number {
  let n = 0;
  for (let x = m; x; x &= x - 1) n++;
  return n;
}

export function toNumber(v: string | null): number | null {
  if (v === null) return null;
  if (v.trim() === "*") return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** One entry per mana-cost symbol that constrains colour: the colours that can pay it. */
function costSymbols(cost: string): number[][] {
  const out: number[][] = [];
  for (const m of cost.matchAll(/\{([^}]+)\}/g)) {
    const options = m[1]!.toUpperCase().split("/");
    // An option that isn't a colour letter (generic number, X, C, Phyrexian P) is payable in any deck.
    if (options.some((o) => !(o in BIT))) continue;
    out.push(options.map((o) => BIT[o as Color]));
  }
  return out;
}

export interface IndexedCard {
  card: SiteCard;
  nameLc: string;
  names: string[];
  textLc: string;
  typeLc: string;
  mask: number;
  mv: number;
  pow: number | null;
  tou: number | null;
  rarity: string;
  rarityRank: number;
  tags: Set<string>;
  symbols: number[][];
  isLand: boolean;
  isBasic: boolean;
}

export function indexCard(card: SiteCard): IndexedCard {
  const mask = maskOf(card.colors);
  const flat = (s: string) => s.toLowerCase().replace(/\s+/g, " ");
  const rarity = normRarity(card.rarity);
  return {
    card,
    nameLc: card.name.toLowerCase(),
    names: [card.name.toLowerCase(), ...(card.backFace ? [card.backFace.name.toLowerCase()] : [])],
    textLc: flat(card.text + (card.backFace ? ` ${card.backFace.text}` : "")),
    typeLc: flat(card.typeLine + (card.backFace ? ` ${card.backFace.typeLine}` : "")),
    mask,
    mv: card.manaValue,
    pow: toNumber(card.power),
    tou: toNumber(card.toughness),
    rarity,
    rarityRank: RARITIES.indexOf(rarity as (typeof RARITIES)[number]),
    tags: new Set(card.tags.map((t) => t.toLowerCase())),
    symbols: costSymbols(card.cost),
    isLand: card.types.includes("Land"),
    isBasic: card.types.includes("Land") && card.supertypes.includes("Basic"),
  };
}

/** Can a deck whose colours are `query` cast this card? Hybrid symbols count as castable by either colour. */
export function playableIn(c: IndexedCard, query: number): boolean {
  // A land that makes every colour (five-colour land) works in any coloured deck.
  if (c.isLand && bitCount(c.mask) >= 5 && query !== 0) return true;
  if (c.symbols.length === 0) return (c.mask & ~query) === 0;
  return c.symbols.every((opts) => opts.some((b) => (b & query) !== 0));
}
