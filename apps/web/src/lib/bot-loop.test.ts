import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cardsFileSchema } from "@tbld/cards";
import fixture from "@tbld/cards/fixture";
import { addCopy, emptyDeck, toList, type DeckInput } from "@tbld/rules";
import { closeTestDb, resetTestDb } from "@/test/db";
import type { GameServerMatch } from "./game-server";

const cards = cardsFileSchema.parse(fixture).cards;
const forest = cards.find((c) => c.name === "Test Forest")!;

function deckInput(): DeckInput {
  let s = emptyDeck("standard");
  s = addCopy(s, "Test Bear", { section: "main", category: null }, undefined, 4);
  s = addCopy(s, "Test Forest", { section: "main", category: null }, forest.basicVersions![1]!.picture, 56);
  return { name: "Bears", format: "standard", visibility: "public", description: "", list: toList(s) };
}

describe.skipIf(!process.env.TEST_DATABASE_URL)("TumbleBot against itself for spectating (needs TEST_DATABASE_URL)", () => {
  let db: Awaited<ReturnType<typeof resetTestDb>>;
  let s: typeof import("@/db/schema");
  let p: typeof import("./play");
  let loop: typeof import("./bot-loop");
  const sent: GameServerMatch[] = [];
  const deleted: string[] = [];
  let deckId = "";

  beforeAll(async () => {
    process.env.GAME_SERVER_SECRET = "test-secret";
    db = await resetTestDb();
    s = await import("@/db/schema");
    p = await import("./play");
    loop = await import("./bot-loop");
    (await import("./game-server")).setGameServer({ createMatch: async (m) => void sent.push(m), deleteMatch: async (id) => void deleted.push(id) });
    const { importCards } = await import("./card-import");
    await importCards(db, cards, { date: "2026-01-01", source: "import" });
    await db.insert(s.user).values([
      { id: "admin", name: "admin", email: "admin@x.test", username: "admin", displayUsername: "Admin", role: "admin" },
      { id: "plain", name: "plain", email: "plain@x.test", username: "plain", displayUsername: "Plain" },
    ]);
    deckId = await (await import("./decks")).createDeck(db, "admin", deckInput());
    await db.update(s.deck).set({ botPick: true, visibility: "public" }).where(eq(s.deck.id, deckId));
  });
  afterAll(closeTestDb);

  it("lets only an admin start it, as one endless match of two AIs, and runs one at a time", async () => {
    await expect(loop.startBotLoop(db, "plain", ["", ""])).rejects.toThrow(/admins/);
    const id = await loop.startBotLoop(db, "admin", ["", deckId], 1); // a random Choice deck for seat 1
    expect(id.startsWith("obs-")).toBe(true);
    expect(sent.at(-1)).toMatchObject({ matchId: id, endless: true, spectators: true, players: [{ seat: 1, ai: true }, { seat: 2, ai: true }] });
    await expect(loop.startBotLoop(db, "admin", ["", ""])).rejects.toThrow(/already/);
    expect((await loop.currentBotLoop(db))?.id).toBe(id);
  });

  it("records every game in the statistics with its decks, keeps no logs, and stops on request", async () => {
    const id = (await loop.currentBotLoop(db))!.id;
    await p.applyEvent(db, { type: "match_started", matchId: id });
    await p.applyEvent(db, { type: "game_ended", matchId: id, game: 1, winnerSeat: 1, reason: "game_loss", log: ["a long log"], firstSeat: 1, botUsed: [false, false] });
    await p.applyEvent(db, { type: "game_ended", matchId: id, game: 2, winnerSeat: 2, reason: "game_loss", log: ["a long log"], firstSeat: 2, botUsed: [false, false] });
    const stats = await db.select().from(s.gameStat).where(eq(s.gameStat.matchId, id));
    expect(stats.map((g) => [g.gameNo, g.excluded, g.seat1Ai, g.seat2Ai, g.seat1Deck?.deckId])).toEqual([[1, false, true, true, deckId], [2, false, true, true, deckId]]);
    expect((await db.select().from(s.matchGame).where(eq(s.matchGame.matchId, id))).map((g) => g.log)).toEqual([[], []]);
    expect(await loop.currentBotLoop(db)).toMatchObject({ games: 2, wins: [1, 1] });

    await expect(loop.stopBotLoop(db, "plain")).rejects.toThrow(/admins/);
    await loop.stopBotLoop(db, "admin");
    expect(deleted).toContain(id);
    expect(await loop.currentBotLoop(db)).toBeNull();
    const [m] = await db.select().from(s.match).where(eq(s.match.id, id));
    expect(m).toMatchObject({ status: "finished", endReason: "stopped" });
    expect((await db.select().from(s.matchPlayer).where(eq(s.matchPlayer.matchId, id))).map((r) => r.deckId)).toEqual([null, null]);
    expect((await db.select().from(s.gameStat).where(eq(s.gameStat.matchId, id))).length).toBe(2); // the games stay counted
  });

  it("rates each deck like a player of its own from every game, but not a mirror", async () => {
    const r = await import("./bot-ratings");
    expect((await db.select().from(s.botDeckRating)).length).toBe(0); // the mirror above changed nothing
    const other = await (await import("./decks")).createDeck(db, "admin", { ...deckInput(), name: "Other bears" });
    await db.update(s.deck).set({ botPick: true, visibility: "public" }).where(eq(s.deck.id, other));
    const id = await loop.startBotLoop(db, "admin", [deckId, other], 1);
    for (const [game, winner] of [[1, 1], [2, 1], [3, null]] as const) await p.applyEvent(db, { type: "game_ended", matchId: id, game, winnerSeat: winner, reason: winner ? "game_loss" : "draw", log: [] });
    const rows = await r.botDeckLadder(db, "standard");
    const a = rows.find((x) => x.deckId === deckId)!;
    const b = rows.find((x) => x.deckId === other)!;
    expect([a.wins, a.losses, a.draws, b.wins, b.losses, b.draws]).toEqual([2, 0, 1, 0, 2, 1]);
    expect(a.rating).toBeGreaterThan(b.rating);
    await loop.stopBotLoop(db, "admin");
    // Off the list: the rating is hidden and stays as it was, and a game against it rates neither deck
    const kept = async (id: string) => (await db.select().from(s.botDeckRating).where(eq(s.botDeckRating.deckId, id)))[0];
    const before = [await kept(deckId), await kept(other)];
    await db.update(s.deck).set({ botPick: false }).where(eq(s.deck.id, deckId));
    await r.rateDecks(db, deckId, other, 1);
    expect([await kept(deckId), await kept(other)]).toEqual(before);
    expect((await r.botDeckLadder(db, "standard")).map((x) => x.deckId)).toEqual([other]);
    // A deck never on the list gets no rating at all
    const never = await (await import("./decks")).createDeck(db, "admin", { ...deckInput(), name: "Never listed" });
    await r.rateDecks(db, never, other, 1);
    expect(await kept(never)).toBeUndefined();
    expect(await kept(other)).toEqual(before[1]);
  });

  it("as best of three, rates only when a match is decided, never after one game", async () => {
    const r = await import("./bot-ratings");
    const x = await (await import("./decks")).createDeck(db, "admin", { ...deckInput(), name: "Bears X" });
    const y = await (await import("./decks")).createDeck(db, "admin", { ...deckInput(), name: "Bears Y" });
    for (const d of [x, y]) await db.update(s.deck).set({ botPick: true, visibility: "public" }).where(eq(s.deck.id, d));
    const id = await loop.startBotLoop(db, "admin", [x, y], 3);
    const end = (game: number, winner: number | null) => p.applyEvent(db, { type: "game_ended", matchId: id, game, winnerSeat: winner, reason: winner ? "game_loss" : "draw", log: [] });
    const rated = async () => (await db.select().from(s.botDeckRating).where(inArray(s.botDeckRating.deckId, [x, y]))).length;
    await end(1, 1);
    await end(2, 2);
    expect(await rated()).toBe(0); // one game each: nothing yet
    await end(3, 1); // the match is decided
    const a = (await db.select().from(s.botDeckRating).where(eq(s.botDeckRating.deckId, x)))[0]!;
    expect([a.wins, a.losses]).toEqual([1, 0]);
    await end(4, 2); // the first game of the next match
    expect((await db.select().from(s.botDeckRating).where(eq(s.botDeckRating.deckId, y)))[0]!.losses).toBe(1);
    await loop.stopBotLoop(db, "admin"); // cut off before it is decided
    const after = (await db.select().from(s.botDeckRating).where(eq(s.botDeckRating.deckId, x)))[0]!;
    expect([after.wins, after.losses]).toEqual([1, 0]);
  });
});
