import { describe, expect, it } from "vitest";
import { deckArtCard } from "./deck-art";

const g = (name: string, ...cards: string[]) => ({ name, cards: cards.map((n) => ({ name: n })) });
const land = (n: string) => n === "Island";

describe("deckArtCard", () => {
  it("takes the non-land card with the most copies", () => {
    expect(deckArtCard([g("Stuff", "A", "B", "B", "C"), g("Lands", "Island", "Island", "Island")], land)?.name).toBe("B");
  });
  it("breaks ties with the card listed first", () => {
    expect(deckArtCard([g("Stuff", "A", "B", "A", "B")], land)?.name).toBe("A");
    expect(deckArtCard([g("Stuff", "B", "A"), g("More", "A", "B")], land)?.name).toBe("B");
  });
  it("skips lands wherever they are listed, and gives null for a deck of lands", () => {
    expect(deckArtCard([g("Stuff", "Island", "Island", "X")], land)?.name).toBe("X");
    expect(deckArtCard([g("Lands (19)", "Island")], land)).toBeNull();
  });
});

describe("deckArtCard with keystone cards", () => {
  it("takes the keystone card with the most copies, even a land", () => {
    const groups = [g("Stuff", "A", "A", "A", "K1", "K2", "K2"), g("Lands", "Island", "Island", "Island", "Island")];
    expect(deckArtCard(groups, land, ["K1", "K2"])?.name).toBe("K2");
    expect(deckArtCard(groups, land, ["Island"])?.name).toBe("Island");
  });
  it("breaks ties by list order, not deck order", () => {
    expect(deckArtCard([g("Stuff", "K2", "K1")], land, ["K1", "K2"])?.name).toBe("K1");
  });
  it("falls back to the ordinary rule when no keystone card is in the deck", () => {
    expect(deckArtCard([g("Stuff", "A", "B", "B")], land, ["Z"])?.name).toBe("B");
    expect(deckArtCard([g("Stuff", "A", "B", "B")], land, [])?.name).toBe("B");
  });
});
