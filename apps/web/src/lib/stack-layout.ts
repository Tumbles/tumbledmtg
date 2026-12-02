/** One column-shaped piece of a category: a whole category, or a share of a long one. */
export interface StackPart<T> {
  name: string;
  /** Cards in the whole category, shown on the first part only. */
  total: number;
  first: boolean;
  cards: T[];
}

export interface StackLayoutOptions {
  columns: number;
  /** Height of a card, of the visible strip of each covered card, and of a heading, in any one unit. */
  card: number;
  strip: number;
  heading: number;
}

/** A category is first split over at most this many columns; more only when that would leave columns empty. */
const MAX_PARTS = 3;

const height = (n: number, o: StackLayoutOptions) => o.heading + o.strip * (n - 1) + o.card;

/**
 * Arranges categories as stacks in columns, aiming for a roughly rectangular block. A category much taller than the average column
 * is split over up to 3 columns; the pieces are then placed tallest first, each in the shortest column, so short stacks end up above or below one another.
 * Within a column the stacks keep their original order, and the columns are ordered by their first stack. Empty columns are dropped.
 */
export function layoutStacks<T>(stacks: { name: string; cards: T[] }[], o: StackLayoutOptions): StackPart<T>[][] {
  let cols: StackPart<T>[][] = [];
  for (let max = MAX_PARTS; max <= Math.max(MAX_PARTS, o.columns); max++) {
    cols = arrange(stacks, o, max);
    if (cols.length >= o.columns) break;
  }
  return cols;
}

function arrange<T>(stacks: { name: string; cards: T[] }[], o: StackLayoutOptions, maxParts: number): StackPart<T>[][] {
  const live = stacks.filter((s) => s.cards.length > 0);
  if (!live.length) return [];
  const total = live.reduce((n, s) => n + height(s.cards.length, o), 0);
  // No column is aimed shorter than a stack of 4 cards, so that a few cards are not spread over several columns
  const target = Math.max(total / o.columns, height(4, o));
  const parts: { part: StackPart<T>; order: number }[] = [];
  live.forEach((s, i) => {
    const n = s.cards.length;
    const k = Math.min(maxParts, o.columns, n, Math.max(1, Math.round(height(n, o) / target)));
    const size = Math.ceil(n / k);
    for (let p = 0; p * size < n; p++) parts.push({ part: { name: s.name, total: n, first: p === 0, cards: s.cards.slice(p * size, (p + 1) * size) }, order: parts.length });
  });
  const cols: { h: number; items: typeof parts }[] = Array.from({ length: o.columns }, () => ({ h: 0, items: [] }));
  for (const item of [...parts].sort((a, b) => height(b.part.cards.length, o) - height(a.part.cards.length, o) || a.order - b.order)) {
    // Pieces of one category go in different columns, so a category is never split vertically within a column
    const free = cols.filter((c) => !c.items.some((i) => i.part.name === item.part.name));
    const col = (free.length ? free : cols).reduce((best, c) => (c.h < best.h ? c : best));
    col.items.push(item);
    col.h += height(item.part.cards.length, o);
  }
  // Columns read left to right in category order, so the column holding the first category comes first and the one holding only the last comes last.
  return cols
    .filter((c) => c.items.length)
    .map((c) => c.items.sort((a, b) => a.order - b.order))
    .sort((a, b) => a[0]!.order - b[0]!.order)
    .map((items) => items.map((i) => i.part));
}
