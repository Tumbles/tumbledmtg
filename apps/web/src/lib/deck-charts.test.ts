import { describe, expect, it } from "vitest";
import type { Color, SiteCard } from "@tbld/cards";
import { deckCharts } from "./deck-charts";

const card = (name: string, cost: string, types = ["Creature"], colors: Color[] = []) => ({ name, cost, types, colors }) as unknown as SiteCard;
const land = (name: string, colors: Color[]) => card(name, "", ["Land"], colors);

describe("deckCharts", () => {
  it("counts costs and symbols per copy, with split halves and castable back sides", () => {
    const c = deckCharts([
      { card: card("Cryptic Lich", "{1}{U}{U}"), count: 4 },
      { card: card("Fire_Ice", "{1}{R} // {1}{U}"), count: 1 },
      { card: land("Ritual Site", ["R"]), count: 2 },
      { card: card("Free", "{0}"), count: 3 },
    ], { "Ritual Site": "{R}" });
    expect(c.curve).toEqual([{ cost: 1, count: 2 }, { cost: 2, count: 2 }, { cost: 3, count: 4 }]);
    expect(c.symbols).toEqual([0, 9, 0, 3, 0]);
  });
  it("leaves out a land colour that only five-colour lands provide", () => {
    const c = deckCharts([{ card: land("Rainbow", ["W", "U", "B", "R", "G"]), count: 4 }, { card: land("Island", ["U"]), count: 6 }], {});
    expect(c.lands).toEqual([0, 10, 0, 0, 0]);
  });
});
