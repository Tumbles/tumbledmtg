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
  it("a card's score is its copies plus its tier number: 4 copies in tier 1 beat 2 copies in tier 2", () => {
    const groups = [g("Stuff", "A", "A", "A", "A", "B", "B")];
    expect(deckArtCard(groups, kind, [t("B", 2)])?.name).toBe("A");
  });
  it("equal scores go to the higher tier: 3 copies in tier 1 tie with 2 copies in tier 2, and tier 2 wins", () => {
    const groups = [g("Stuff", "A", "A", "A", "B", "B")];
    expect(deckArtCard(groups, kind)?.name).toBe("A");
    expect(deckArtCard(groups, kind, [t("B", 2)])?.name).toBe("B");
  });
  it("equal scores in the same tier go to the higher place on the list; in tier 1 the deck's own order, a nonbasic land last", () => {
    const groups = [g("Stuff", "A", "B", "C", "Gate")];
    expect(deckArtCard(groups, kind, [t("C", 2), t("B", 2)])?.name).toBe("C");
    expect(deckArtCard(groups, kind, [t("B", 2), t("C", 2)])?.name).toBe("B");
    expect(deckArtCard(groups, kind)?.name).toBe("A");
    expect(deckArtCard([g("Lands", "Gate"), g("Stuff", "X")], kind)?.name).toBe("X");
  });
  it("a higher tier does not always win: one copy in tier 5 scores 6, four copies in tier 3 score 7", () => {
    const groups = [g("Stuff", "A", "B", "B", "B", "B")];
    expect(deckArtCard(groups, kind, [t("A", 5), t("B", 3)])?.name).toBe("B");
  });
});

describe("raiseToKeystone", () => {
  const deck = [g("Stuff", "A", "A", "A", "B", "Island")];
  it("3 copies of A and 1 of B, both in tier 1: choosing B puts it in tier 3 (tier 2 only ties at 3 against 4)", () => {
    const list = raiseToKeystone(deck, kind, [], "B")!;
    expect(list).toEqual([t("B", 3)]);
    expect(deckArtCard(deck, kind, list)?.name).toBe("B");
  });
  it("the card that already is the keystone card goes up to tier 2 from the bottom tier, does nothing from tier 2 or higher, and a basic land is refused", () => {
    expect(raiseToKeystone(deck, kind, [], "A")).toEqual([t("A", 2)]);
    expect(raiseToKeystone(deck, kind, [t("X", 2)], "A")).toEqual([t("X", 2), t("A", 2)]);
    expect(raiseToKeystone(deck, kind, [t("A", 2), t("X", 2)], "A")).toEqual([t("A", 2), t("X", 2)]);
    expect(raiseToKeystone(deck, kind, [t("A", 3)], "A")).toEqual([t("A", 3)]);
    expect(raiseToKeystone(deck, kind, [], "Island")).toBeNull();
  });
  it("takes the lowest tier that wins, and within it the lowest place that wins", () => {
    const d = [g("Stuff", "A", "B", "B", "A")];
    expect(raiseToKeystone(d, kind, [], "B")).toEqual([t("B", 2)]); // 2+2 beats A's 2+1
    // A and X are both in tier 2 (A higher); B needs tier 2 and the place above A: it ties A's 4 and the higher place wins
    expect(raiseToKeystone(d, kind, [t("A", 2), t("X", 2)], "B")).toEqual([t("B", 2), t("A", 2), t("X", 2)]);
    // a place below A loses the tie, so it does not stop there; the place just above A is the lowest that wins
    expect(raiseToKeystone(d, kind, [t("X", 2), t("A", 2)], "B")).toEqual([t("X", 2), t("B", 2), t("A", 2)]);
  });
  it("moves no other card", () => {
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
