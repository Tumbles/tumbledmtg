import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cardsFileSchema } from "@tbld/cards";
import fixture from "@tbld/cards/fixture";
import { addCopy, emptyDeck, toList, type DeckInput } from "@tbld/rules";
import { closeTestDb, resetTestDb } from "@/test/db";
import { GUESTS_PER_HOUR, guestCookieValue, isGuestEmail, readGuestCookie, takeGuestSlot } from "./guest";

const cards = cardsFileSchema.parse(fixture).cards;
const forest = cards.find((c) => c.name === "Test Forest")!;

describe("guest cookie and limit", () => {
  it("reads only cookies the site signed", () => {
    expect(readGuestCookie(guestCookieValue("guest_a", "k"), "k")).toBe("guest_a");
    expect(readGuestCookie(guestCookieValue("guest_a", "k"), "other")).toBeNull();
    expect(readGuestCookie("guest_a.forged", "k")).toBeNull();
    expect(readGuestCookie(undefined, "k")).toBeNull();
  });
  it("limits new guests per address per hour", () => {
    for (let i = 0; i < GUESTS_PER_HOUR; i++) expect(takeGuestSlot("1.2.3.4", 1000)).toBe(true);
    expect(takeGuestSlot("1.2.3.4", 2000)).toBe(false);
    expect(takeGuestSlot("5.6.7.8", 2000)).toBe(true);
    expect(takeGuestSlot("1.2.3.4", 3_700_000)).toBe(true);
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("guests (needs TEST_DATABASE_URL)", () => {
  let db: Awaited<ReturnType<typeof resetTestDb>>;
  let p: typeof import("./play");
  let guest: string;
  let deckId: string;
  const sent: import("./game-server").GameServerMatch[] = [];

  beforeAll(async () => {
    process.env.GAME_SERVER_SECRET = "test-secret";
    db = await resetTestDb();
    p = await import("./play");
    (await import("./game-server")).setGameServer({ createMatch: async (m) => void sent.push(m), deleteMatch: async () => {} });
    const { importCards } = await import("./card-import");
    await importCards(db, cards, { date: "2026-01-01", source: "import" });
    const s = await import("@/db/schema");
    await db.insert(s.user).values({ id: "a", name: "a", email: "a@x.test", username: "a" });
    let d = emptyDeck("standard");
    d = addCopy(d, "Test Bear", { section: "main", category: null }, undefined, 4);
    d = addCopy(d, "Test Forest", { section: "main", category: null }, forest.basicVersions![1]!.picture, 56);
    const input: DeckInput = { name: "Bears", format: "standard", visibility: "public", description: "", list: toList(d) };
    deckId = await (await import("./decks")).createDeck(db, "a", input);
    await db.update(s.deck).set({ visibility: "public" }); // a new deck is private
    guest = await (await import("./guest")).createGuest(db);
  });
  afterAll(closeTestDb);

  it("a guest starts a TumbleBot game with a playable public deck, one at a time", async () => {
    const { getMatch } = p;
    const id = await p.startTumbleBotGame(db, guest, deckId);
    expect((await getMatch(db, id))!.players.map((x) => x.name)).toEqual(["Guest", "TumbleBot"]);
    // The game server is told which seat is a visitor's, for the end-of-game window
    expect(sent.at(-1)!.guest).toEqual({ seat: 1, deckId });
    await expect(p.startTumbleBotGame(db, guest, deckId)).rejects.toThrow("Finish your current match");
    expect(isGuestEmail("a@x.test")).toBe(false);
  });
});
