import { describe, expect, it } from "vitest";
import { layoutStacks } from "./stack-layout";

const o = { columns: 5, card: 274, strip: 28, heading: 30 };
const stack = (name: string, n: number) => ({ name, cards: Array.from({ length: n }, (_, i) => i) });
const count = (cols: ReturnType<typeof layoutStacks<number>>) => cols.flat().reduce((n, p) => n + p.cards.length, 0);

describe("layoutStacks", () => {
  it("splits a long category when the others are short", () => {
    const cols = layoutStacks([stack("Creatures", 22), stack("Sorceries", 4), stack("Instants", 6), stack("Artifacts", 1)], o);
    expect(count(cols)).toBe(33);
    expect(cols.flat().filter((p) => p.name === "Creatures").length).toBeGreaterThan(1);
  });
  it("spreads two very unequal categories over up to 5 columns", () => {
    const cols = layoutStacks([stack("Stuff", 40), stack("Lands", 24)], o);
    expect(count(cols)).toBe(64);
    expect(cols.length).toBeGreaterThanOrEqual(4);
    expect(cols.flat().filter((p) => p.name === "Stuff").length).toBeLessThanOrEqual(3);
  });
  it("puts the pieces of a split category in different columns", () => {
    const cols = layoutStacks([stack("Stuff", 40), stack("Lands", 20)], { ...o, columns: 4 });
    for (const col of cols) {
      const names = col.map((p) => p.name);
      expect(new Set(names).size).toBe(names.length);
    }
  });
  it("keeps a small category in one piece, and stacks small ones in one column", () => {
    const cols = layoutStacks([stack("A", 3)], o);
    expect(cols).toHaveLength(1);
    expect(cols[0]).toHaveLength(1);
  });
  it("is empty for no cards", () => expect(layoutStacks([stack("A", 0)], o)).toEqual([]));
});
