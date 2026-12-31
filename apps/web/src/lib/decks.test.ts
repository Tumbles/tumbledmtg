import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cardsFileSchema } from "@tbld/cards";
import fixture from "@tbld/cards/fixture";
import { addCopy, emptyDeck, toList, type DeckInput } from "@tbld/rules";
import { closeTestDb, resetTestDb } from "@/test/db";

const cards = cardsFileSchema.parse(fixture).cards;
const forest = cards.find((c) => c.name === "Test Forest")!;

function input(n: number): DeckInput {
  let s = emptyDeck("standard");
  s = addCopy(s, "Test Bear", { section: "main", category: null }, undefined, n);
  s = addCopy(s, "Test Forest", { section: "main", category: s.sections.main!.categories[0]!.id }, forest.basicVersions![1]!.picture, 56);
  s = addCopy(s, "Not A Card", { section: "maybe", category: null });
  return { name: "Bears", format: "standard", visibility: "public", description: "", list: toList(s) };
}

describe.skipIf(!process.env.TEST_DATABASE_URL)("decks (needs TEST_DATABASE_URL)", () => {
  let db: Awaited<ReturnType<typeof resetTestDb>>;
  let s: typeof import("@/db/schema");
  let d: typeof import("./decks");

  beforeAll(async () => {
    db = await resetTestDb();
    s = await import("@/db/schema");
    d = await import("./decks");
    const { importCards } = await import("./card-import");
    await importCards(db, cards, { date: "2026-01-01", source: "import" });
    await db.insert(s.user).values([{ id: "u1", name: "One", email: "1@x.test", username: "one" }, { id: "u2", name: "Two", email: "2@x.test", username: "two" }]);
  });
  afterAll(closeTestDb);

  let id = "";
  it("creates a deck whose entries reference card versions and basic arts", async () => {
    id = await d.createDeck(db, "u1", input(4));
    const deck = await d.getDeck(db, id, "u1");
    expect(deck).toMatchObject({ name: "Bears", owner: "one", versionNo: 1 });
    const [bear, land, unknown] = deck!.list.entries;
    expect(bear!.cardVersionId).toEqual(expect.any(Number));
    expect(land!.basicArtId).toEqual(expect.any(Number));
    expect(unknown).toMatchObject({ name: "Not A Card", cardId: null, cardVersionId: null });
    const [v] = await db.select().from(s.deckVersion).where(eq(s.deckVersion.deckId, id));
    expect(v!.legal).toBe(true);
  });

  it("keeps cards at 0 copies for the owner only, outside the list and without a new version", async () => {
    const zero = { name: "Test Bear", count: 0 as const, section: "side", category: null, position: 0 };
    const withZero = input(4);
    withZero.list.placeholders = [zero];
    expect(await d.saveDeck(db, "u1", id, withZero)).toEqual({ versionNo: 1 });
    const mine = await d.getDeck(db, id, "u1");
    expect(mine!.placeholders).toEqual([zero]);
    expect(mine!.list.entries.some((e) => e.count === 0)).toBe(false);
    // A new deck is private; others see the owner's rows at 0 neither then nor when it is shared
    await db.update(s.deck).set({ visibility: "unlisted" }).where(eq(s.deck.id, id));
    expect((await d.getDeck(db, id, "u2"))!.placeholders).toEqual([]);
    await db.update(s.deck).set({ visibility: "private" }).where(eq(s.deck.id, id));
    await d.saveDeck(db, "u1", id, input(4));
    expect((await d.getDeck(db, id, "u1"))!.placeholders).toEqual([]);
  });

  it("lists TumbleBot's Choice decks: public picks only, the viewer's own included", async () => {
    const picked = await d.createDeck(db, "u1", { ...input(4), name: "Picked" });
    const hidden = await d.createDeck(db, "u1", { ...input(4), name: "Hidden" });
    await db.update(s.deck).set({ botPick: true, visibility: "public" }).where(eq(s.deck.id, picked));
    await db.update(s.deck).set({ botPick: true, visibility: "private" }).where(eq(s.deck.id, hidden));
    expect((await d.listBotChoiceRanked(db, ["standard"])).map((x) => x.id)).toEqual([picked]);
    await db.update(s.deck).set({ botPick: false }).where(eq(s.deck.id, picked));
  });

  it("Save makes a new version only when the list changed", async () => {
    expect(await d.saveDeck(db, "u1", id, { ...input(4), name: "Renamed" })).toEqual({ versionNo: 1 });
    expect(await d.saveDeck(db, "u1", id, input(3))).toEqual({ versionNo: 2 });
    expect(await d.saveDeck(db, "u2", id, input(2))).toBeNull();
    expect((await db.select().from(s.deckVersion).where(eq(s.deckVersion.deckId, id))).map((v) => v.legal).sort()).toEqual([false, true]);
  });

  it("personal decks are private to their owner; a published list is a locked public copy, found by card", async () => {
    const priv = await d.createDeck(db, "u1", input(4));
    expect(await d.getDeck(db, priv, "u2")).toBeNull();
    expect(await d.getDeck(db, priv, "u1")).not.toBeNull();
    expect(await d.getDeck(db, id, "u2")).toBeNull();
    expect(await d.publicDecksWithCard(db, "Test Bear")).toEqual([]);
    expect(await d.publishDeck(db, "u2", id)).toBeNull();
    const pub = await d.publishDeck(db, "u1", id);
    expect(pub).toMatchObject({ created: true });
    expect(await d.publishDeck(db, "u1", id)).toEqual({ deckId: pub!.deckId, created: false });
    expect(await d.getDeck(db, pub!.deckId, "u2")).toMatchObject({ published: true, sourceDeckId: id, name: "Bears", versionNo: 1, owner: "one" });
    expect((await d.publicDecksWithCard(db, "Test Bear")).map((x) => x.id)).toEqual([pub!.deckId]);
    expect(await d.publicDecksWithCard(db, "Not A Card")).toEqual([]);
    expect((await d.publishedFrom(db, id)).map((x) => [x.id, x.versionNo])).toEqual([[pub!.deckId, 2]]);
    // The published copy never changes, whatever happens to the personal deck
    await d.saveDeck(db, "u1", id, input(2));
    expect((await d.getDeck(db, pub!.deckId, null))!.list.entries[0]!.count).toBe(3);
    // Only a list published by hand keeps the maybeboard; an event's copy of the same deck has none
    expect((await d.getDeck(db, pub!.deckId, null))!.list.entries.some((e) => e.section === "maybe")).toBe(true);
    const [cur] = await db.select({ v: s.deck.currentVersionId }).from(s.deck).where(eq(s.deck.id, id));
    const auto = await d.publishVersion(db, cur!.v!);
    expect((await d.getDeck(db, auto.deckId, null))!.list.entries.some((e) => e.section === "maybe")).toBe(false);
    expect((await d.publishVersion(db, cur!.v!)).deckId).toBe(auto.deckId);
    await expect(d.saveDeck(db, "u1", pub!.deckId, input(1))).rejects.toThrow(d.DeckLockedError);
    expect(await d.deleteDeck(db, "u1", pub!.deckId)).toBe(false);
    expect(await d.deleteDeck(db, "u2", id)).toBe(false);
    expect(await d.deleteDeck(db, "u1", id)).toBe(true);
    expect(await d.getDeck(db, id, "u1")).toBeNull();
    expect(await d.getDeck(db, pub!.deckId, null)).not.toBeNull(); // deleting the personal deck leaves the public record
  });

  it("keeps the last 50 autosaves per user", async () => {
    for (let i = 0; i < 53; i++) await d.addAutosave(db, "u2", { deckId: null, name: `A${i}`, format: "standard", list: input(1).list });
    await d.addAutosave(db, "u1", { deckId: "nonexistent", name: "B", format: "standard", list: input(1).list });
    const list = await d.listAutosaves(db, "u2");
    expect(list).toHaveLength(50);
    expect(list[0]!.name).toBe("A52");
    expect((await d.listAutosaves(db, "u1"))[0]!.deckId).toBeNull();
    expect(await d.getAutosave(db, "u1", list[0]!.id)).toBeNull();
  });
});
