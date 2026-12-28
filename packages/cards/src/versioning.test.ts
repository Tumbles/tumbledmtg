import { describe, expect, it } from "vitest";
import fixture from "../fixtures/sample-cards.json";
import { cardsFileSchema } from "./schema";
import { decideVersion, functionalKey, gameHash, pictureSignature } from "./versioning";

const cards = cardsFileSchema.parse(fixture).cards;
const bear = cards.find((c) => c.name === "Test Bear")!;
const latest = (c: typeof bear) => ({ gameHash: gameHash(c), pictureSignature: pictureSignature(c) });

describe("decideVersion", () => {
  it("fixture matches the schema", () => expect(cards).toHaveLength(24));
  it("new card without history", () => expect(decideVersion(undefined, bear)).toBe("new-card"));
  it("unchanged when only metadata differs", () => {
    const next = { ...bear, status: "placeholder" as const, tags: ["x"], rarity: "rare", related: ["y"] };
    expect(decideVersion(latest(bear), next)).toBe("unchanged");
  });
  it.each([
    ["cost", { cost: "{2}{G}", manaValue: 3 }],
    ["type", { typeLine: "Creature — Bear Druid" }],
    ["power", { power: "3" }],
    ["text", { text: "Trample" }],
    ["picture", { picture: "b".repeat(64), pictureFile: "b.png" }],
  ])("new version when %s changes", (_n, change) => {
    expect(decideVersion(latest(bear), { ...bear, ...change })).toBe("new-version");
  });
  it("a back-face change counts", () => {
    const moth = cards.find((c) => c.backFace)!;
    const next = { ...moth, backFace: { ...moth.backFace!, text: "Trample, haste" } };
    expect(decideVersion(latest(moth), next)).toBe("new-version");
  });
  it("hash ignores key order", () => {
    const reordered = JSON.parse(JSON.stringify(bear, Object.keys(bear).reverse()));
    expect(gameHash(reordered)).toBe(gameHash(bear));
  });
});

describe("functionalKey", () => {
  const withText = { ...bear, text: "Flying (This creature can't be blocked except by creatures with flying.)" };
  it("ignores art, reminder text, case and spacing", () => {
    const next = { ...withText, text: "flying  [Evasion.]", picture: "b".repeat(64), pictureFile: "b.png" };
    expect(functionalKey(next)).toBe(functionalKey(withText));
  });
  it("treats 'enters play' and 'enters' as the same", () => {
    const a = { ...bear, text: "Whenever another Zombie enters play under your control, tap target creature." };
    const b = { ...bear, text: "Whenever another Zombie enters under your control, tap target creature." };
    expect(functionalKey(a)).toBe(functionalKey(b));
  });
  it("treats 'converted mana cost' and 'mana value' as the same", () => {
    const a = { ...bear, text: "Counter target spell with converted mana cost 3 or less." };
    const b = { ...bear, text: "Counter target spell with mana value 3 or less." };
    expect(functionalKey(a)).toBe(functionalKey(b));
  });
  it.each([
    ["When this comes into play, draw a card.", "When this enters, draw a card."],
    ["When this creature is put into a graveyard from play, his or her owner draws a card.", "When this creature dies, their owner draws a card."],
    ["Put a creature card from your hand into play.", "Put a creature card from your hand onto the battlefield."],
    ["Whenever this leaves play, draw.", "Whenever this leaves the battlefield, draw."],
    ["Escape\u20143B, Exile two other cards. It can\u2019t block.", "Escape-3B, Exile two other cards. It can't block."],
    ["Choose one -\n* Draw a card.\n* Gain 2 life.", "Choose one -\n\u2022 Draw a card.\n\u2022 Gain 2 life."],
    ["Create a 1/1 white Spirit creature token.", "Create a 1/1 white Spirit token."],
    ["Choose one \u2014\n- Draw a card.\n- Gain 2 life.", "Choose one \u2014\nDraw a card.\nGain 2 life."],
    ["Spells cost {1} more to cast.", "Spells cost {1} more."],
    ["The elected player draws.", "The chosen player draws."],
  ])("old and new templating match: %s", (a, b) => {
    expect(functionalKey({ ...bear, text: a })).toBe(functionalKey({ ...bear, text: b }));
  });
  it.each([
    ["cost", { cost: "{2}{G}" }],
    ["type", { typeLine: "Creature — Bear Druid" }],
    ["toughness", { toughness: "9" }],
    ["text", { text: "Trample" }],
    ["sign", { text: withText.text + " -1/-1" }],
  ])("differs when %s changes", (_n, change) => {
    expect(functionalKey({ ...withText, ...change })).not.toBe(functionalKey(withText));
  });
});
