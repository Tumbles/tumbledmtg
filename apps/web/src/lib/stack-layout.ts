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

const height = (n: number, o: StackLayoutOptions) => o.heading + o.strip * (n - 1) + o.card;

/** A category of at most this many cards is kept whole, moved to the next column if it does not fit. */
const SMALL = 5;

/** Fills columns left to right, up to height `limit`; null when more than `o.columns` columns are needed. */
function fill<T>(stacks: { name: string; cards: T[] }[], o: StackLayoutOptions, limit: number): StackPart<T>[][] | null {
  const cols: StackPart<T>[][] = [[]];
  let h = 0;
  const next = () => {
    cols.push([]);
    h = 0;
  };
  for (const s of stacks) {
    const n = s.cards.length;
    let idx = 0;
    while (idx < n) {
      const rem = n - idx;
      const space = limit - h;
      const fit = space >= o.heading + o.card ? Math.floor((space - o.heading - o.card) / o.strip) + 1 : 0;
      let m: number;
      if (n <= SMALL) {
        if (fit >= n) m = n;
        else if (h > 0) { next(); continue; }
        else return null;
      } else if (fit >= rem) {
        m = rem;
      } else {
        m = fit;
        if (m < 2 && h > 0) { next(); continue; }
        if (m < 1) return null;
        if (rem - m === 1 && m > 2) m--; // no piece of a single card
      }
      cols[cols.length - 1]!.push({ name: s.name, total: n, first: idx === 0, cards: s.cards.slice(idx, idx + m) });
      h += height(m, o);
      idx += m;
      if (idx < n) next();
    }
  }
  return cols.length > o.columns ? null : cols.filter((c) => c.length);
}

/**
 * Arranges categories as stacks in columns, aiming for a rectangular block: the cards are laid out in category order, column after column,
 * with the smallest column height that fits them all. A long category continues in the next column (so its pieces are never in one column),
 * and a category of up to 5 cards is not split. Columns read left to right in category order.
 */
export function layoutStacks<T>(stacks: { name: string; cards: T[] }[], o: StackLayoutOptions): StackPart<T>[][] {
  const live = stacks.filter((s) => s.cards.length > 0);
  if (!live.length) return [];
  let lo = height(4, o);
  let hi = live.reduce((n, s) => n + height(s.cards.length, o), 0);
  hi = Math.max(hi, lo);
  let best = fill(live, o, hi)!;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    const r = fill(live, o, mid);
    if (r) {
      hi = mid;
      best = r;
    } else lo = mid;
  }
  return fill(live, o, lo) ?? best;
}
