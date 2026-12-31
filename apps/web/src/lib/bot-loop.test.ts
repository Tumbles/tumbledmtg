import { eq } from "drizzle-orm";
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
    const id = await loop.startBotLoop(db, "admin", ["", deckId]); // a random Choice deck for seat 1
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
});
