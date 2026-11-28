import type { SiteCard } from "@tbld/cards";
import type { ParsedQuery } from "./ast";
import { compile } from "./evaluate";
import { indexCard, type IndexedCard } from "./index-cards";
import { comparator } from "./order";
import { parseQuery } from "./parse";

export type { Node, Op, OrderKey, ParsedQuery } from "./ast";
export { parseQuery } from "./parse";

export interface SearchIndex {
  readonly entries: readonly IndexedCard[];
}

/** Build once per card pool; reuse for every query. */
export function buildIndex(cards: readonly SiteCard[]): SearchIndex {
  return { entries: cards.map(indexCard) };
}

export interface SearchResult {
  cards: SiteCard[];
  warnings: string[];
  parsed: ParsedQuery;
}

export function search(index: SearchIndex, query: string): SearchResult {
  const parsed = parseQuery(query);
  const warnings = [...parsed.warnings];
  const test = parsed.root ? compile(parsed.root, (m) => warnings.push(m)) : () => true;
  const cards = index.entries
    .filter(test)
    .sort(comparator(parsed.order, parsed.dir))
    .map((e) => e.card);
  return { cards, warnings, parsed };
}
