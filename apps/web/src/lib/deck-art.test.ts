import { describe, expect, it } from "vitest";
import { deckArtCard, lowerPlace, placeInList, raiseToKeystone, type CardKind } from "./deck-art";

const g = (name: string, ...cards: string[]) => ({ name, cards: cards.map((n) => ({ name: n })) });
const kind = (n: string): CardKind => (n === "Island" ? "basic" : n === "Gate" ? "land" : "other");
const t = (name: string, tier: number) => ({ name, tier });

describe("deckArtCard", () => {
  it("takes the card with the most copies; ties go to the one the deck lists first", () => {
    expect(deckArtCard([g("Stuff", "A", "B", "B", "C"), g("Lands", "Island", "Island", "Island")], kind)?.name).toBe("B");
    expect(deckArtCard([g("Stuff", "B", "A", "A", "B")], kind)?.name).toBe("B");
  });
  it("never takes a basic land, and a nonbasic land loses ties to any other card", () => {
    expect(deckArtCard([g("Lands (19)", "Island")], kind)).toBeNull();
    expect(deckArtCard([g("Lands", "Gate", "Gate"), g("Stuff", "X", "X")], kind)?.name).toBe("X");
    expect(deckArtCard([g("Lands", "Gate", "Gate", "Gate"), g("Stuff", "X", "X")], kind)?.name).toBe("Gate");
  });
  it("a higher tier beats more copies; a tier breaks ties by list order", () => {
    const groups = [g("Stuff", "A", "A", "A", "B", "C", "C", "Gate")];
    expect(deckArtCard(groups, kind, [t("B", 2)])?.name).toBe("B");
    expect(deckArtCard(groups, kind, [t("B", 2), t("Gate", 3)])?.name).toBe("Gate");
    expect(deckArtCard(groups, kind, [t("C", 2), t("B", 2)])?.name).toBe("C");
    expect(deckArtCard(groups, kind, [t("B", 2), t("C", 2)])?.name).toBe("C");
  });
});

describe("raiseToKeystone", () => {
  const deck = [g("Stuff", "A", "A", "A", "B", "Island")];
  it("raises B (1 copy) above A (3 copies) by one tier", () => {
    const list = raiseToKeystone(deck, kind, [], "B")!;
    expect(list).toEqual([t("B", 2)]);
    expect(deckArtCard(deck, kind, list)?.name).toBe("B");
  });
  it("the card that already is the keystone card goes up to tier 2 from the bottom tier, does nothing from tier 2 or higher, and a basic land is refused", () => {
    expect(raiseToKeystone(deck, kind, [], "A")).toEqual([t("A", 2)]);
    expect(raiseToKeystone(deck, kind, [t("X", 2)], "A")).toEqual([t("X", 2), t("A", 2)]);
    expect(raiseToKeystone(deck, kind, [t("A", 2), t("X", 2)], "A")).toEqual([t("A", 2), t("X", 2)]);
    expect(raiseToKeystone(deck, kind, [t("A", 3)], "A")).toEqual([t("A", 3)]);
    expect(raiseToKeystone(deck, kind, [], "Island")).toBeNull();
  });
  it("equal copies in tier 1 goes to tier 2; in a higher tier it goes just above", () => {
    const d = [g("Stuff", "A", "B", "B", "A")];
    expect(raiseToKeystone(d, kind, [], "B")).toEqual([t("B", 2)]);
    expect(raiseToKeystone(d, kind, [t("X", 2), t("A", 2)], "B")).toEqual([t("X", 2), t("B", 2), t("A", 2)]);
  });
  it("keeps raising past another card already in that tier, and moves nothing else", () => {
    const d = [g("Stuff", "A", "A", "B", "C", "C")];
    const before = [t("C", 2), t("A", 2), t("Z", 5)];
    const after = raiseToKeystone(d, kind, before, "B")!;
    expect(deckArtCard(d, kind, after)?.name).toBe("B");
    expect(after.filter((e) => e.name !== "B")).toEqual(before);
  });
});

describe("lowerPlace", () => {
  const l = [{ name: "A", tier: 3 }, { name: "B", tier: 2 }, { name: "C", tier: 2 }];
  it("lowering a card puts it at the top of the tier below, raising one enters at the bottom", () => {
    const p = lowerPlace(3);
    expect(p).toEqual({ tier: 2, index: 0 });
    expect(placeInList(l, "A", p.tier, p.index).map((e) => `${e.name}${e.tier}`)).toEqual(["A2", "B2", "C2"]);
    expect(placeInList(l, "C", 3).map((e) => `${e.name}${e.tier}`)).toEqual(["A3", "C3", "B2"]);
  });
  it("lowering into the bottom tier takes the card off the list, and into an empty tier just creates it", () => {
    expect(lowerPlace(2)).toEqual({ tier: 1, index: 0 });
    expect(placeInList(l, "B", 1, 0).map((e) => e.name)).toEqual(["A", "C"]);
    expect(placeInList([{ name: "A", tier: 4 }], "A", 3, 0)).toEqual([{ name: "A", tier: 3 }]);
  });
});

describe("placeInList", () => {
  it("inserts at an index within a tier, creates tiers in order and removes at tier 1", () => {
    const l = [t("A", 3), t("B", 2), t("C", 2)];
    expect(placeInList(l, "D", 2, 1).map((e) => e.name)).toEqual(["A", "B", "D", "C"]);
    expect(placeInList(l, "D", 5).map((e) => e.name)).toEqual(["D", "A", "B", "C"]);
    expect(placeInList(l, "D", 2).map((e) => e.name)).toEqual(["A", "B", "C", "D"]);
    expect(placeInList(l, "B", 1).map((e) => e.name)).toEqual(["A", "C"]);
  });
});
