import { describe, expect, it } from "vitest";
import type { StoredEntry } from "@tbld/rules";
import { rollDailyDeck, sharedCards } from "./daily-deck";

const e = (name: string, count: number, section = "main") => ({ name, count, section }) as StoredEntry;

describe("Deck of the Day", () => {
  it("counts the copies two main decks have in common, leaving sideboards out", () => {
    expect(sharedCards([e("Island", 2)], [e("Island", 4)])).toBe(2);
    expect(sharedCards([e("Island", 3), e("Island", 2), e("Bolt", 4, "side")], [e("Island", 9), e("Bolt", 4)])).toBe(5);
  });
  it("skips the decks left out, then tries the wider pool, and always picks", () => {
    expect(rollDailyDeck(1, ["a", "b"], [], new Set(["a"]))).toBe("b");
    for (let day = 0; day < 20; day++) expect(rollDailyDeck(day, ["a"], ["b"], new Set(["a"]))).toBe("b");
    expect(rollDailyDeck(1, ["a"], [], new Set(["a"]))).toBe("a");
  });
});
