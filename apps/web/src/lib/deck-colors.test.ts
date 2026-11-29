import { describe, expect, it } from "vitest";
import type { Color } from "@tbld/cards";
import type { StoredEntry } from "@tbld/rules";
import { deckColors } from "./deck-colors";

const entry = (name: string, count: number, section = "main"): StoredEntry => ({ name, count, section, category: null, position: 0 });
const colors: Record<string, Color[]> = { Bear: ["G"], Bolt: ["R"], Charm: ["G", "R"], Forest: [] };

describe("deckColors", () => {
  it("counts each copy for every colour of its card and skips the maybeboard", () => {
    const shares = deckColors([entry("Bear", 2), entry("Charm", 2), entry("Forest", 20), entry("Bolt", 9, "maybe")], (n) => colors[n]);
    expect(shares).toEqual([0, 0, 0, 2 / 6, 4 / 6]);
  });
  it("is all zero for a colourless deck", () => {
    expect(deckColors([entry("Forest", 20)], (n) => colors[n])).toEqual([0, 0, 0, 0, 0]);
  });
});
