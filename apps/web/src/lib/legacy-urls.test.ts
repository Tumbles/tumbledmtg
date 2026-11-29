import { describe, expect, it } from "vitest";
import { legacyRedirect } from "./legacy-urls";

describe("legacyRedirect", () => {
  it("cards", () => {
    expect(legacyRedirect("/card=Searing%20Touch")).toBe("/card/Searing%20Touch");
    expect(legacyRedirect("/card=Urza's%20Tower")).toBe("/card/Urza's%20Tower");
  });
  it("searches with and without a page", () => {
    expect(legacyRedirect("/search=c:%2Bwu")).toBe("/search?q=c%3A%2Bwu");
    expect(legacyRedirect("/search=t:elf%20o:(a,b)&pg=3")).toBe("/search?q=t%3Aelf+o%3A%28a%2Cb%29&page=3");
    expect(legacyRedirect("/search=null")).toBe("/search");
    expect(legacyRedirect("/search=&pg=2")).toBe("/search?page=2");
  });
  it("fixed pages and unknowns", () => {
    expect(legacyRedirect("/standardrules")).toBe("/rules/standard");
    expect(legacyRedirect("/decklist=TphnguJu2KJb4QliYv4J")).toBe("/decks/TphnguJu2KJb4QliYv4J");
    expect(legacyRedirect("/decklist=")).toBeNull();
    expect(legacyRedirect("/profile=abc")).toBeNull();
    expect(legacyRedirect("/tournament=9289381")).toBe("/tournaments/challonge-9289381");
    expect(legacyRedirect("/tournament=tbldmtgweekly07_07_20214130")).toBe("/tournaments");
    expect(legacyRedirect("/%E0%A4%A")).toBeNull();
  });
});
