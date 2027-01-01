import type { SiteCard } from "@tbld/cards";
import type { Node, ParsedQuery } from "./ast";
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

/** True when the query asks nothing about cards, only about deck titles. */
function onlyTitles(node: Node): boolean {
  if (node.type === "and" || node.type === "or") return node.children.every(onlyTitles);
  if (node.type === "not") return onlyTitles(node.child);
  return node.type === "word" || (node.type === "term" && node.key === "title");
}

/**
 * The decks page's search: plain words and title: match the deck's title, and the other terms must all fit one card in the deck.
 * A query of title terms alone also finds decks with no cards in the pool.
 */
export function searchDecks<D>(index: SearchIndex, query: string, decks: readonly D[], read: (deck: D) => { title: string; cards: readonly string[] }): { decks: D[]; warnings: string[] } {
  const parsed = parseQuery(query);
  const warnings = [...parsed.warnings];
  const root = parsed.root;
  if (!root) return { decks: [...decks], warnings };
  let title = "";
  const test = compile(root, (m) => warnings.push(m), index.allTags, () => title);
  const byName = new Map(index.entries.map((e) => [e.card.name, e]));
  // A title-only test never looks at the card it is given
  const noCard = onlyTitles(root) ? index.entries[0] : undefined;
  const found = decks.filter((d) => {
    const deck = read(d);
    title = deck.title;
    if (noCard) return test(noCard);
    return deck.cards.some((name) => {
      const card = byName.get(name);
      return card !== undefined && test(card);
    });
  });
  return { decks: found, warnings };
}
