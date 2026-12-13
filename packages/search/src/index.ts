import type { SiteCard } from "@tbld/cards";
import type { ParsedQuery } from "./ast";
import { compile } from "./evaluate";
import { indexCard, type IndexedCard } from "./index-cards";
import { comparator } from "./order";
import { parseQuery } from "./parse";

export type { Node, Op, OrderKey, ParsedQuery } from "./ast";
export { parseQuery } from "./parse";
export { indexCard, type IndexedCard } from "./index-cards";
export { defaultCompare } from "./order";

export interface SearchIndex {
  readonly entries: readonly IndexedCard[];
  readonly allTags: ReadonlySet<string>;
}

/** Build once per card pool; reuse for every query. */
export function buildIndex(cards: readonly SiteCard[]): SearchIndex {
  const entries = cards.map(indexCard);
  return { entries, allTags: new Set(entries.flatMap((e) => [...e.tags])) };
}

export interface SearchResult {
  cards: SiteCard[];
  warnings: string[];
  parsed: ParsedQuery;
}

/** `also` is a second query that results must match too (the deckbuilder's filter buttons); its order and warnings are ignored. */
export function search(index: SearchIndex, query: string, also?: string): SearchResult {
  const parsed = parseQuery(query);
  const warnings = [...parsed.warnings];
  const test = parsed.root ? compile(parsed.root, (m) => warnings.push(m), index.allTags) : () => true;
  const extra = also ? parseQuery(also).root : null;
  const test2 = extra ? compile(extra, () => {}, index.allTags) : () => true;
  const cards = index.entries
    .filter((e) => test(e) && test2(e))
    .sort(comparator(parsed.order, parsed.dir))
    .map((e) => e.card);
  return { cards, warnings, parsed };
}
