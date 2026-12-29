import { describe, expect, it } from "vitest";
import { cardsFileSchema, type SiteCard } from "@tbld/cards";
import fixture from "@tbld/cards/fixture";
import {
  addCategory, addCopy, changeFormat, deckCounts, deleteCategory, DUPLEX, emptyDeck, exportDeckText, findByName, fromList,
  lowerCopy, moveCategory, moveRow, parseDeckText, removeCopy, sectionTotal, sortGroup, STANDARD, toList, validate, countedEntries,
  type DeckState,
} from "./index";

const cards = cardsFileSchema.parse(fixture).cards;
const byName = new Map(cards.map((c) => [c.name.toLowerCase(), c]));
const lookup = (n: string): SiteCard | undefined => byName.get(n.toLowerCase());
const forest = lookup("Test Forest")!;
const art = (i: number) => forest.basicVersions![i]!.picture;
const main = (s: DeckState) => s.sections.main!;
const lands = (s: DeckState) => main(s).categories[0]!;

describe("layout", () => {
  it("a new deck has Lands and Stuff categories in the main deck, Stuff last", () => {
    expect(main(emptyDeck("standard")).categories.map((c) => c.name)).toEqual(["Lands", "Stuff"]);
  });

  it("adding a card already in the section adds to its row without moving it", () => {
    let s = emptyDeck("standard");
    s = addCopy(s, "Test Bear", { section: "main", category: null });
    s = addCopy(s, "Test Bolt", { section: "main", category: null });
    s = addCopy(s, "Test Bear", { section: "main", category: lands(s).id });
    expect(main(s).loose.map((r) => `${r.count} ${r.name}`)).toEqual(["2 Test Bear", "1 Test Bolt"]);
    expect(lands(s).rows).toEqual([]);
  });

  it("removing the last copy removes the row", () => {
    let s = addCopy(emptyDeck("standard"), "Test Bear", { section: "main", category: null });
    s = removeCopy(s, "main", main(s).loose[0]!.id);
    expect(main(s).loose).toEqual([]);
  });

  it("right-click lowers a row to 0 and keeps it; at 0 it removes the row", () => {
    let s = addCopy(emptyDeck("standard"), "Test Bear", { section: "main", category: null }, undefined, 2);
    const id = main(s).loose[0]!.id;
    s = lowerCopy(s, "main", id);
    s = lowerCopy(s, "main", id);
    expect(main(s).loose.map((r) => `${r.count} ${r.name}`)).toEqual(["0 Test Bear"]);
    s = addCopy(s, "Test Bear", { section: "main", category: null });
    expect(main(s).loose[0]!.count).toBe(1);
    s = lowerCopy(lowerCopy(s, "main", id), "main", id);
    expect(main(s).loose).toEqual([]);
  });

  it("rows at 0 are not counted, validated or exported, and removeCopy removes them", () => {
    let s = addCopy(emptyDeck("standard"), "Test Bear", { section: "main", category: null }, undefined, 5);
    s = addCopy(s, "Test Bolt", { section: "main", category: null });
    s = lowerCopy(s, "main", main(s).loose[1]!.id);
    expect(sectionTotal(s.sections.main)).toBe(5);
    expect(deckCounts(s, STANDARD).has("test bolt")).toBe(false);
    expect(countedEntries(s).map((e) => e.name)).toEqual(["Test Bear"]);
    expect(toList(s).entries.map((e) => e.name)).toEqual(["Test Bear"]);
    s = removeCopy(s, "main", main(s).loose[1]!.id);
    expect(main(s).loose.map((r) => r.name)).toEqual(["Test Bear"]);
  });

  it("a basic land row lowered to 0 remembers its art", () => {
    let s = emptyDeck("standard");
    const at = { section: "main", category: lands(s).id };
    s = addCopy(s, "Test Forest", at, art(1), 1);
    const id = lands(s).rows[0]!.id;
    s = lowerCopy(s, "main", id);
    expect(lands(s).rows[0]).toMatchObject({ count: 0, arts: [{ art: art(1), count: 0 }] });
    expect(toList(s).entries).toEqual([]);
    // It is saved apart from the deck's entries, and comes back on reload.
    const saved = toList(s);
    expect(saved.placeholders).toMatchObject([{ count: 0 }]);
    expect(toList(fromList(saved, "standard"))).toEqual(saved);
    s = addCopy(s, "Test Forest", at);
    expect(lands(s).rows[0]).toMatchObject({ count: 1, arts: [{ art: art(1), count: 1 }] });
  });

  it("basic lands keep a count per art; a collapsed row acts on the highest-count art", () => {
    let s = emptyDeck("standard");
    const at = { section: "main", category: lands(s).id };
    s = addCopy(s, "Test Forest", at, art(0), 2);
    s = addCopy(s, "Test Forest", at, art(2), 3);
    const row = lands(s).rows[0]!;
    expect(row.count).toBe(5);
    s = removeCopy(s, "main", row.id);
    expect(lands(s).rows[0]!.arts).toEqual([{ art: art(0), count: 2 }, { art: art(2), count: 2 }]);
  });

  it("dragging a row within its section moves the row; into another section moves one copy", () => {
    let s = emptyDeck("standard");
    s = addCopy(s, "Test Bear", { section: "main", category: null }, undefined, 3);
    const id = main(s).loose[0]!.id;
    s = moveRow(s, "main", id, { section: "main", category: lands(s).id });
    expect(main(s).loose).toEqual([]);
    expect(lands(s).rows[0]!.count).toBe(3);
    s = moveRow(s, "main", id, { section: "side", category: null });
    expect(lands(s).rows[0]!.count).toBe(2);
    expect(s.sections.side!.loose[0]!.count).toBe(1);
  });

  it("reorders rows and categories", () => {
    let s = emptyDeck("standard");
    for (const n of ["Test Bear", "Test Bolt", "Test Elf"]) s = addCopy(s, n, { section: "main", category: null });
    s = moveRow(s, "main", main(s).loose[0]!.id, { section: "main", category: null, index: 3 });
    expect(main(s).loose.map((r) => r.name)).toEqual(["Test Bolt", "Test Elf", "Test Bear"]);
    const added = addCategory(s, "main", "Creatures");
    s = moveCategory(added.state, "main", added.id, 0);
    expect(main(s).categories.map((c) => c.name)).toEqual(["Creatures", "Lands", "Stuff"]);
    s = deleteCategory(s, "main", added.id);
    expect(main(s).categories.map((c) => c.name)).toEqual(["Lands", "Stuff"]);
  });

  it("sorts a category", () => {
    let s = emptyDeck("standard");
    for (const n of ["Test Forest", "Test Giant", "Test Bolt"]) s = addCopy(s, n, { section: "main", category: null });
    s = sortGroup(s, "main", null, (a, b) => a.localeCompare(b));
    expect(main(s).loose.map((r) => r.name)).toEqual(["Test Bolt", "Test Forest", "Test Giant"]);
  });

  it("round-trips through the stored list", () => {
    let s = emptyDeck("standard");
    s = addCopy(s, "Test Bear", { section: "main", category: null }, undefined, 4);
    s = addCopy(s, "Test Forest", { section: "main", category: lands(s).id }, art(1), 7);
    s = addCopy(s, "Test Forest", { section: "main", category: lands(s).id }, art(0), 2);
    s = addCategory(s, "side", "Empty").state;
    s = addCopy(s, "Test Bolt", { section: "maybe", category: null });
    const list = toList(s);
    expect(toList(fromList(list, "standard"))).toEqual(list);
    expect(list.categories.side).toEqual(["Empty"]);
  });

  it("changing format moves cards from missing sections to the maybeboard", () => {
    let s = addCopy(emptyDeck("standard"), "Test Bolt", { section: "side", category: null }, undefined, 2);
    s = addCopy(s, "Test Bear", { section: "maybe", category: null });
    s = changeFormat(s, "duplex");
    expect(Object.keys(s.sections).sort()).toEqual(["captain", "main", "maybe"]);
    expect(s.sections.maybe!.loose.map((r) => `${r.count} ${r.name}`)).toEqual(["1 Test Bear", "2 Test Bolt"]);
  });
});

describe("validate", () => {
  it("Standard: 60-card main deck, 15-card sideboard, 4 copies, basics exempt, online status", () => {
    let s = emptyDeck("standard");
    s = addCopy(s, "Test Forest", { section: "main", category: null }, art(0), 50);
    s = addCopy(s, "Test Bear", { section: "main", category: null }, undefined, 4);
    s = addCopy(s, "Test Bear", { section: "side", category: null }, undefined, 1);
    s = addCopy(s, "Test Giant", { section: "main", category: null }, undefined, 1);
    s = addCopy(s, "Nonexistent Card", { section: "main", category: null });
    s = addCopy(s, "Test Angel", { section: "maybe", category: null }, undefined, 9);
    const v = validate(STANDARD, countedEntries(s), lookup);
    expect(v.counts.map((c) => c.count)).toEqual([56, 1]);
    expect(v.problems.map((p) => p.text)).toEqual([
      "Main has 56 cards; it needs at least 60.",
      "5 copies of Test Bear; the limit is 4.",
      "Not in the card pool: Nonexistent Card",
      "Can't be played online yet: Test Giant",
    ]);
    expect([...v.marked].sort()).toEqual(["Nonexistent Card", "Test Giant"]);
    expect(v.legal).toBe(false);
  });

  it("Duplex: captains must be legendary creatures; one copy of a legendary card", () => {
    let s = emptyDeck("duplex");
    s = addCopy(s, "Test Legend", { section: "captain", category: null });
    s = addCopy(s, "Test Bear", { section: "captain", category: null });
    s = addCopy(s, "Test Legend", { section: "main", category: null });
    s = addCopy(s, "Test Forest", { section: "main", category: null }, art(0), 119);
    const v = validate(DUPLEX, countedEntries(s), lookup);
    expect(v.problems.filter((p) => p.kind === "rule").map((p) => p.text)).toEqual([
      "2 copies of Test Legend; the limit is 1 for a legendary card.",
      "A captain must be a legendary creature that isn't an Eldrazi: Test Bear",
    ]);
  });
});

describe("copy limits written on a card", () => {
  const bear = lookup("Test Bear")!;
  const mk = (name: string, text: string): SiteCard => ({ ...bear, name, text });
  const custom = new Map([["one", mk("One", "A deck may contain only one card named One.")], ["ten", mk("Ten", "A deck may contain up to ten cards named Ten.")], ["any", mk("Any", "A deck may contain any number of cards named Any.")]]);
  const look = (n: string) => custom.get(n.toLowerCase()) ?? lookup(n);
  const run = (name: string, n: number) => {
    let s = emptyDeck("standard");
    s = addCopy(s, "Test Forest", { section: "main", category: null }, art(0), 60);
    s = addCopy(s, name, { section: "main", category: null }, undefined, n);
    return validate(STANDARD, countedEntries(s), look).problems.filter((p) => p.kind === "rule");
  };
  it("only one: two copies are illegal and marked", () => {
    expect(run("One", 1)).toEqual([]);
    const p = run("One", 2);
    expect(p).toHaveLength(1);
    expect(p[0]!.cards).toEqual(["One"]);
  });
  it("up to ten and any number replace the format limit", () => {
    expect(run("Ten", 10)).toEqual([]);
    expect(run("Ten", 11)).toHaveLength(1);
    expect(run("Any", 30)).toEqual([]);
  });
});

describe("text import and export", () => {
  it("reads plain and Cockatrice lists, basic arts and unknown names", () => {
    const text = "4 Test Bear\n2x TBLD Test Bolt\nTest Forest 32\n// comment\n\nSB: 3 TBLD Test Elf\nMaybeboard\n1 Mystery";
    const r = parseDeckText(text, STANDARD, lookup);
    expect(r.lines).toEqual([
      { name: "Test Bear", count: 4, section: "main" },
      { name: "Test Bolt", count: 2, section: "main" },
      { name: "Test Forest", count: 1, section: "main", art: art(2) },
      { name: "Test Elf", count: 3, section: "side" },
      { name: "Mystery", count: 1, section: "maybe" },
    ]);
    expect(r.unknown).toEqual(["Mystery"]);
  });

  it("a Cockatrice sideboard holds a Duplex deck's captains", () => {
    expect(parseDeckText("SB: 1 TBLD Test Legend", DUPLEX, lookup).lines[0]!.section).toBe("captain");
  });

  it("exports and re-imports the same list", () => {
    let s = emptyDeck("standard");
    s = addCopy(s, "Test Bear", { section: "main", category: null }, undefined, 4);
    s = addCopy(s, "Test Forest", { section: "main", category: lands(s).id }, art(1), 5);
    s = addCopy(s, "Test Elf", { section: "side", category: null }, undefined, 2);
    s = addCopy(s, "Test Moth", { section: "maybe", category: null });
    const list = toList(s);
    expect(exportDeckText(list, STANDARD, lookup, "plain")).toBe("4 Test Bear\n5 Test Forest 04\n\nSideboard\n2 Test Elf\n\nMaybeboard\n1 Test Moth\n");
    const cockatrice = exportDeckText(list, STANDARD, lookup, "cockatrice");
    expect(cockatrice).toBe("4 TBLD Test Bear\n5 TBLD Test Forest 04\n\nSB: 2 TBLD Test Elf\n");
    const back = parseDeckText(cockatrice, STANDARD, lookup).lines;
    expect(back[1]).toEqual({ name: "Test Forest", count: 5, section: "main", art: art(1) });
    expect(findByName(s, "main", "test forest")?.row.count).toBe(5);
  });
});
