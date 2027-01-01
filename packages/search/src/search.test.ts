import { describe, expect, it } from "vitest";
import { cardsFileSchema } from "@tbld/cards";
import fixture from "@tbld/cards/fixture";
import { buildIndex, parseQuery, search, searchDecks } from "./index";

const index = buildIndex(cardsFileSchema.parse(fixture).cards);
const names = (q: string) => search(index, q).cards.map((c) => c.name);

describe("terms", () => {
  it("bare words, name: and title: match the card name, not its text", () => {
    expect(names("giant")).toEqual(names("name:giant"));
    expect(names("flying")).toEqual([]);
    expect(search(index, 'name:giant text:""')).toMatchObject({ warnings: [] });
    expect(names("name:test name:bear")).toEqual(["Test Bear"]);
    expect(names("name:giant")).toEqual(["Test Giant Spider", "Test Giant"]);
    expect(names("title:giant")).toEqual(names("name:giant"));
  });
  it("quoted phrases and exact names", () => {
    expect(names('name:"giant spider"')).toEqual(["Test Giant Spider"]);
    expect(names('!"test giant"')).toEqual(["Test Giant"]);
    expect(names("!test")).toEqual([]);
  });
  it("oracle text, with ~ for the card name", () => {
    expect(names("o:flying")).toEqual(["Test Spirit Maker", "Test Azorius Sphinx", "Test Angel"]);
    expect(names('o:"~ deals 3"')).toEqual(["Test Bolt"]);
  });
  it("type line includes subtypes and supertypes", () => {
    expect(names("t:elf")).toEqual(["Test Elf"]);
    expect(names("t:legendary")).toEqual(["Test Legend"]);
    expect(names("t:flash")).toEqual(["Test Bolt", "Test Counterspell", "Test Draw Spell", "Test Bant Charm"]);
  });
  it("mana value and power/toughness", () => {
    expect(names("mv=7")).toEqual(["Test Colorless Titan"]);
    expect(names("mv>=6")).toEqual(["Test Giant", "Test Colorless Titan"]);
    expect(names("pow>tou t:creature")).toEqual(["Test Rakdos Imp", "Test Zombie"]);
    expect(names("pow>=6")).toEqual(["Test Giant", "Test Colorless Titan"]);
    expect(names("tou>=5")).toEqual(["Test Giant Spider", "Test Giant", "Test Colorless Titan"]);
  });
  it("rarity with aliases and ordering", () => {
    expect(names("r:mythic")).toEqual(["Test Angel"]);
    expect(names("r>=rare t:creature")).toEqual(["Test Legend", "Test Angel", "Test Giant", "Test Colorless Titan"]);
    expect(names("r:u t:creature")).toContain("Test Rakdos Imp");
  });
  it("tags and is:online", () => {
    expect(names("is:counterspell")).toEqual(["Test Counterspell"]);
    expect(names("tag:new")).toEqual(["Test Legend", "Test Giant"]);
    expect(names("is:counterspe")).toEqual(["Test Counterspell"]);
    expect(search(index, "is:online").cards.every((c) => c.status === "implemented")).toBe(true);
    expect(names("-is:online t:creature")).toContain("Test Giant");
  });
});

describe("colours", () => {
  it("c: means contains", () => {
    expect(names("c:w t:creature")).toEqual(["Test Hybrid Knight", "Test Azorius Sphinx", "Test Angel"]);
    expect(names("c:wu")).toEqual(["Test Azorius Sphinx", "Test Bant Charm"]);
  });
  it("c= is exact, c<= is playable in", () => {
    expect(names("c=wu")).toEqual(["Test Azorius Sphinx"]);
    expect(names("c<=wu t:creature")).toEqual([
      "Test Hybrid Knight", "Test Wall", "Test Azorius Sphinx", "Test Angel", "Test Colorless Titan",
    ]);
  });
  it("hybrid cards are playable in either colour", () => {
    expect(names("c<=w t:knight")).toEqual(["Test Hybrid Knight"]);
    expect(names("c<=b t:knight")).toEqual(["Test Hybrid Knight"]);
    expect(names("c<=g t:knight")).toEqual([]);
  });
  it("colourless and multicolour", () => {
    expect(names("c:c t:creature")).toEqual(["Test Wall", "Test Colorless Titan"]);
    expect(names("c:m mv<=2")).toEqual(["Test Hybrid Knight", "Test Rakdos Imp"]);
  });
  it("old syntax: c:+ and c:=", () => {
    expect(names("c:+wu t:creature")).toEqual(names("c<=wu t:creature"));
    expect(names("c:=wu")).toEqual(names("c=wu"));
  });
  it("old syntax: -c:wu excludes both colours", () => {
    const r = names("-c:wu t:creature");
    expect(r).not.toContain("Test Angel");
    expect(r).not.toContain("Test Azorius Sphinx");
    expect(r).not.toContain("Test Legend");
    expect(r).toContain("Test Zombie");
  });
});

describe("boolean logic", () => {
  it("or, parentheses and negation", () => {
    expect(names("t:creature (c:r or c:u) mv<=2")).toEqual(["Test Rakdos Imp"]);
    expect(names("(c:r or c:u) mv=1")).toEqual(["Test Bolt"]);
    expect(names("c:g or c:u mv=1")).toContain("Test Elf");
    expect(names("t:creature -c:g mv=2")).toEqual(["Test Hybrid Knight", "Test Rakdos Imp", "Test Wall"]);
    expect(names("-(t:creature or t:land) mv=1")).toEqual(["Test Bolt", "Test Ring"]);
  });
  it("OR is only an operator as a standalone word", () => {
    expect(parseQuery("orc").root).toEqual({ type: "word", value: "orc" });
  });
  it("empty query matches everything in default order", () => {
    expect(search(index, "").cards).toHaveLength(24);
  });
});

describe("old syntax", () => {
  it("o:(a,b), o:a,b and o:\"a,b\"", () => {
    expect(names("o:(draw,card)")).toEqual(names("o:draw,card"));
    expect(names("o:(draw,card)")).toContain("Test Draw Spell");
    expect(names('o:"draw,two"')).toEqual(["Test Draw Spell"]);
  });
  it("cmc: and type: aliases", () => {
    expect(names("cmc:7")).toEqual(["Test Colorless Titan"]);
    expect(names("type:elf")).toEqual(["Test Elf"]);
  });
});

describe("ordering", () => {
  it("default order: nonlands first, then mana value, mono before multi, WUBRG", () => {
    const all = names("");
    expect(all.indexOf("Test Bolt")).toBeLessThan(all.indexOf("Test Forest"));
    expect(all.indexOf("Test Tower")).toBeLessThan(all.indexOf("Test Forest"));
    // mv 2: mono in WUBRG order, then multi, then colourless
    const mv2 = names("mv=2 -t:land");
    expect(mv2).toEqual([
      "Test Counterspell", "Test Bear", "Test Moth", "Test Hybrid Knight", "Test Rakdos Imp", "Test Wall",
    ]);
  });
  it("basic lands come last in every order and direction", () => {
    for (const q of ["", "order:name", "order:name dir:desc", "dir:desc", "t:land order:mv dir:desc"]) {
      const basic = search(index, q).cards.map((c) => c.supertypes.includes("Basic"));
      expect(basic.slice(basic.indexOf(true)).every(Boolean), q).toBe(true);
    }
  });
  it("order: and dir:", () => {
    expect(names("t:creature c:g order:name").slice(0, 2)).toEqual(["Test Bear", "Test Elf"]);
    expect(names("t:creature c:g order:name dir:desc")[0]).toBe("Test Moth");
    expect(names("t:creature order:mv dir:desc")[0]).toBe("Test Colorless Titan");
  });
});

describe("bad input", () => {
  it("unknown keys and values warn and are ignored", () => {
    const r = search(index, "bogus:1 c:x t:elf");
    expect(r.cards.map((c) => c.name)).toEqual(["Test Elf"]);
    expect(r.warnings).toHaveLength(2);
  });
  it("unbalanced parentheses and quotes do not throw", () => {
    expect(() => search(index, '(t:elf or "unclosed')).not.toThrow();
    expect(() => search(index, "t:elf )")).not.toThrow();
  });
});

describe("five-colour lands", () => {
  const forest = cardsFileSchema.parse(fixture).cards.find((c) => c.typeLine.includes("Forest"))!;
  const mk = (name: string, colors: string[]) => ({ ...forest, name, colors });
  const idx = buildIndex([mk("Any Land", ["W", "U", "B", "R", "G"]), mk("Duo Land", ["W", "U"])]);
  const n = (q: string) => search(idx, q).cards.map((c) => c.name);
  it("are playable in every colour", () => {
    expect(n("c<=g")).toEqual(["Any Land"]);
    expect(n("c<=wu")).toEqual(["Duo Land", "Any Land"]);
  });
});

describe("deck search", () => {
  const decks = [
    { title: "Giant Stompy", cards: ["Test Giant", "Test Elf"] },
    { title: "Blue Skies", cards: ["Test Angel"] },
    { title: "Empty giant", cards: [] },
  ];
  const titles = (q: string) => searchDecks(index, q, decks, (d) => d).decks.map((d) => d.title);
  it("title: matches the deck title and combines with card terms", () => {
    expect(titles("title:GIANT")).toEqual(["Giant Stompy", "Empty giant"]);
    expect(titles('title:"blue sk"')).toEqual(["Blue Skies"]);
    expect(titles("-title:giant")).toEqual(["Blue Skies"]);
    expect(titles("title:giant t:elf")).toEqual(["Giant Stompy"]);
    expect(titles("title:skies or t:elf")).toEqual(["Giant Stompy", "Blue Skies"]);
    expect(titles("name:angel")).toEqual(["Blue Skies"]);
    expect(titles("card:angel")).toEqual(["Blue Skies"]);
  });
  it("plain words match the deck title", () => {
    expect(titles("giant")).toEqual(["Giant Stompy", "Empty giant"]);
    expect(titles('"blue sk"')).toEqual(["Blue Skies"]);
    expect(titles("giant stompy")).toEqual(["Giant Stompy"]);
    expect(titles("giant t:elf")).toEqual(["Giant Stompy"]);
    expect(titles("angel")).toEqual([]);
  });
});
