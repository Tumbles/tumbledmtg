import { describe, expect, it } from "vitest";
import { backCostOf, buildCards, colorsOf, costToSite, manaValue, parsePool, parseType, parseVerify } from "./pool";

describe("pool format", () => {
  it("costs", () => {
    expect(costToSite("1R")).toBe("{1}{R}");
    expect(costToSite("2R/WR/W")).toBe("{2}{R/W}{R/W}");
    expect(costToSite("2/U2/U")).toBe("{2/U}{2/U}");
    expect(costToSite("1H/W")).toBe("{1}{H/W}");
    expect(costToSite("3G // 3U")).toBe("{3}{G} // {3}{U}");
    expect(costToSite("XXR")).toBe("{X}{X}{R}");
    expect(costToSite("")).toBe("");
    expect(() => costToSite("1r")).toThrow();
  });
  it("mana value", () => {
    expect(manaValue("{X}{R}", "Sorcery")).toBe(1);
    expect(manaValue("{2/U}{2/U}", "Sorcery")).toBe(4);
    expect(manaValue("{3}{G} // {3}{U}", "Sorcery // Sorcery")).toBe(8);
    expect(manaValue("{3}{W}{W} // {W}", "Creature — Angel // Sorcery — Adventure")).toBe(5);
    expect(manaValue("{10}", "Artifact")).toBe(10);
  });
  it("types", () => {
    expect(parseType("Legendary Artifact Creature - Elf Soldier")).toEqual({
      typeLine: "Legendary Artifact Creature — Elf Soldier",
      supertypes: ["Legendary"],
      types: ["Artifact", "Creature"],
      subtypes: ["Elf", "Soldier"],
    });
    expect(parseType("Legnedary Enhantment").typeLine).toBe("Legendary Enchantment");
    expect(parseType("Creature - Angel // Sorcery - Adventure").types).toEqual(["Creature", "Sorcery"]);
  });
  it("colours", () => {
    expect(colorsOf("MGW")).toEqual(["W", "G"]);
    expect(colorsOf("C")).toEqual([]);
    expect(colorsOf("HWUBRG")).toHaveLength(5);
  });
  it("pool text and verify output", () => {
    const [e] = parsePool("# c\n\n[A]\ntext=a\\nb \\\\ c\nrarity=Rare\n");
    expect(e).toEqual({ name: "A", f: { text: "a\nb \\ c", rarity: "Rare" } });
    expect([...parseVerify("implemented-tested\tAtog\nscripted-adapted\tB\nplaceholder-no-script\tC\nblocked\tD\nnoise\n")]).toEqual([
      ["Atog", "implemented"], ["B", "scripted"], ["C", "placeholder"], ["D", "blocked"],
    ]);
  });
  it("builds cards, double-faced cards and basic lands", () => {
    const cards = parsePool(
      [
        "[Atog]", "cost=1R", "type=Creature - Atog", "pt=1/2", "rarity=Common", "color=R", "tags=OLD NEW",
        "[Abandoned Mansion]", "type=Land // Sorcery", "text=Front.\\n---\\nBack.", "rarity=Rare", "color=B", "layout=double-faced", "back=Backyard Resurrection",
        "[Plains2]", "type=Basic Land - Plains", "rarity=Basic", "color=W",
        "[Plains]", "type=Basic Land - Plains", "rarity=Basic", "color=W",
        "[Brutal Subjugation]", "cost=4BBBB", "type=Sorcery", "rarity=Rare", "color=B",
      ].join("\n"),
    );
    const tokens = parsePool("[Backyard Resurrection]\ntype=Sorcery\ntext=Back.\nbackface=1\n[The Monarch]\ntype=Emblem\nrelated=Brutal Subjugation\n");
    const { file, warnings } = buildCards({
      cards,
      tokens,
      status: new Map([["Atog", "implemented"]]),
      picture: (f) => (f === "TBLD Mountain.jpg" ? null : { picture: "a".repeat(64), pictureFile: f }),
      generatedAt: "2026-11-29T00:00:00Z",
    });
    const by = (n: string) => file.cards.find((c) => c.name === n)!;
    expect(by("Atog")).toMatchObject({ cost: "{1}{R}", manaValue: 2, power: "1", toughness: "2", status: "implemented", tags: ["old", "new"], rarity: "common" });
    expect(by("Abandoned Mansion")).toMatchObject({ text: "Front.", types: ["Land"], status: "placeholder" });
    expect(by("Abandoned Mansion").backFace).toMatchObject({ name: "Backyard Resurrection", text: "Back.", pictureFile: "TBLD Backyard Resurrection.jpg" });
    expect(by("Plains").basicVersions?.map((v) => v.pictureFile)).toEqual(["TBLD Plains.jpg", "TBLD Plains2.jpg"]);
    expect(by("Plains")).toMatchObject({ status: "implemented", supertypes: ["Basic"], rarity: "basic" });
    expect(by("Brutal Subjugation").related).toEqual(["The Monarch"]);
    expect(warnings).toEqual([]);
  });
});

describe("backCostOf", () => {
  const script = (mode: string, cost: string) => `Name:Kheru Temple\r\nManaCost:no cost\r\nAlternateMode:${mode}\r\n\r\nALTERNATE\r\n\r\nName:Damnable Pact\r\nManaCost:${cost}\r\n`;
  it("reads the cost of a castable back side only", () => {
    expect(backCostOf(script("Modal", "X B B"))).toEqual(["Kheru Temple", "{X}{B}{B}"]);
    expect(backCostOf(script("DoubleFaced", "no cost"))).toBeNull();
    expect(backCostOf(script("Adventure", "1 W"))).toBeNull();
  });
});
