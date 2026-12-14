import { COLORS, type Color } from "@tbld/cards";
import type { StoredEntry } from "@tbld/rules";

/**
 * How much of each colour a deck plays, as shares of 1 in WUBRG order (all 0 for a colourless deck). Each copy counts once
 * for every colour of its card, so a two-colour card counts for both. The maybeboard is left out; the caller decides whether lands count.
 */
export function deckColors(entries: readonly StoredEntry[], colorsOf: (name: string) => readonly Color[] | undefined): number[] {
  const weight = COLORS.map(() => 0);
  for (const e of entries) {
    if (e.section === "maybe") continue;
    for (const c of colorsOf(e.name) ?? []) weight[COLORS.indexOf(c)]! += e.count;
  }
  const total = weight.reduce((a, b) => a + b, 0);
  return total ? weight.map((w) => w / total) : weight;
}
