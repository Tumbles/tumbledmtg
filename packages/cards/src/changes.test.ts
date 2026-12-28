import { describe, expect, it } from "vitest";
import { changes, type Rules } from "./changes";

const bear: Rules = { cost: "{1}{G}", typeLine: "Creature \u2014 Bear", power: "1", toughness: "2", text: "", back: null };

describe("changes", () => {
  it("gives values before and after", () => {
    expect(changes(bear, { ...bear, power: "2", cost: "{G}" })).toEqual([
      { label: "Cost", from: "{1}{G}", to: "{G}" },
      { label: "Power", from: "1", to: "2" },
    ]);
  });
  it("shows only the changed words with a little around them", () => {
    const a = { ...bear, text: "As this enters play, any opponent may have this deal 4 damage to them. If a player does, this enters play tapped." };
    const b = { ...bear, text: "As this enters, any opponent may have this deal 3 damage to them. If a player does, this enters tapped. (Reminder.)" };
    expect(changes(a, b)).toEqual([{ label: "Text", pieces: [
      { kind: "same", text: "\u2026 may have this deal" }, { kind: "old", text: "4" }, { kind: "new", text: "3" }, { kind: "same", text: "damage to them. If \u2026" },
    ] }]);
  });
  it("names the back", () => {
    expect(changes({ ...bear, back: bear }, { ...bear, back: { ...bear, toughness: "3" } })).toEqual([{ label: "Back toughness", from: "2", to: "3" }]);
  });
  it("says nothing about wording that counts as equal", () => {
    expect(changes({ ...bear, text: "Escape\u2014W. (Old.)" }, { ...bear, text: "Escape-W." })).toEqual([]);
  });
});
