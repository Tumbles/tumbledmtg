import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cardsFileSchema } from "@tbld/cards";
import fixture from "@tbld/cards/fixture";
import { addCopy, emptyDeck, toList, type DeckInput } from "@tbld/rules";
import { closeTestDb, resetTestDb } from "@/test/db";
import { seatToken, verifySeatToken, type GameServerMatch } from "./game-server";

const cards = cardsFileSchema.parse(fixture).cards;
const forest = cards.find((c) => c.name === "Test Forest")!;

function deckInput(extra?: string): DeckInput {
  let s = emptyDeck("standard");
  s = addCopy(s, "Test Bear", { section: "main", category: null }, undefined, 4);
  s = addCopy(s, "Test Forest", { section: "main", category: null }, forest.basicVersions![1]!.picture, 56);
  s = addCopy(s, "Test Elf", { section: "side", category: null }, undefined, 2);
  s = addCopy(s, "Test Angel", { section: "maybe", category: null });
  if (extra) s = addCopy(s, extra, { section: "main", category: null });
  return { name: "Bears", format: "standard", visibility: "private", description: "", list: toList(s) };
}

describe("seat tokens", () => {
  it("verifies, expires and rejects tampering", () => {
    const t = seatToken({ matchId: "m1", seat: 2, userId: "u2", name: "Two" }, 1_000_000, "k");
    expect(verifySeatToken(t, 1_000_000, "k")).toMatchObject({ match: "m1", seat: 2, sub: "u2" });
    expect(verifySeatToken(t, 1_000_000 + 7 * 3600_000, "k")).toBeNull();
    expect(verifySeatToken(t, 1_000_000, "other")).toBeNull();
    const [h, , s] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ sub: "u1", match: "m1", seat: 1, exp: 9e9 })).toString("base64url");
    expect(verifySeatToken(`${h}.${forged}.${s}`, 1_000_000, "k")).toBeNull();
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("online play (needs TEST_DATABASE_URL)", () => {
  let db: Awaited<ReturnType<typeof resetTestDb>>;
  let s: typeof import("@/db/schema");
  let p: typeof import("./play");
  let bus: typeof import("./play-bus");
  const sent: GameServerMatch[] = [];
  let failNext = false;
  const decks: Record<string, string> = {};

  beforeAll(async () => {
    process.env.GAME_SERVER_SECRET = "test-secret";
    db = await resetTestDb();
    s = await import("@/db/schema");
    p = await import("./play");
    bus = await import("./play-bus");
    (await import("./game-server")).setGameServer({
      createMatch: async (m) => {
        if (failNext) { failNext = false; throw new Error("down"); }
        sent.push(m);
      },
      deleteMatch: async () => {},
    });
    const { importCards } = await import("./card-import");
    await importCards(db, cards, { date: "2026-01-01", source: "import" });
    await db.insert(s.user).values(["a", "b", "c"].map((u) => ({ id: u, name: u, email: `${u}@x.test`, username: u, displayUsername: u.toUpperCase() })));
    const { createDeck } = await import("./decks");
    for (const u of ["a", "b", "c"]) decks[u] = await createDeck(db, u, deckInput());
    decks.offline = await createDeck(db, "a", deckInput("Test Giant"));
  });
  afterAll(closeTestDb);
  beforeEach(async () => {
    await db.delete(s.queueEntry);
    await db.update(s.openGame).set({ status: "cancelled" });
    await db.update(s.match).set({ status: "finished" });
    sent.length = 0;
  });

  it("refuses decks that can't be played online, and other players' decks", async () => {
    await expect(p.createOpenGame(db, "a", { format: "standard", bestOf: 1, clock: "10", deckId: decks.offline! })).rejects.toThrow(/Can't be played online yet: Test Giant/);
    await expect(p.createOpenGame(db, "a", { format: "standard", bestOf: 1, clock: "10", deckId: decks.b! })).rejects.toThrow(/one of your decks/);
    await expect(p.createOpenGame(db, "a", { format: "duplex", bestOf: 1, clock: "10", deckId: decks.a! })).rejects.toThrow(/format/);
  });

  it("plays a custom game with a password from creation to result", async () => {
    const gid = await p.createOpenGame(db, "a", { format: "standard", bestOf: 3, clock: "15", deckId: decks.a!, password: "pw" });
    expect((await p.playState(db, null)).games).toMatchObject([{ id: gid, host: "A", locked: true, bestOf: 3 }]);
    await p.joinQueue(db, "a", "standard-ranked", decks.a!);
    await expect(p.joinOpenGame(db, "b", gid, { deckId: decks.b!, password: "no" })).rejects.toThrow(/Wrong password/);
    const mid = await p.joinOpenGame(db, "b", gid, { deckId: decks.b!, password: "pw" });

    expect(sent).toHaveLength(1);
    const m = sent[0]!;
    expect(m).toMatchObject({ matchId: mid, format: "standard", bestOf: 3, clock: { seconds: 900 }, disconnectSeconds: 180, readySeconds: null, sideboardSeconds: 120 });
    expect(m.players.map((x) => [x.seat, x.userId, x.name])).toEqual([[1, "a", "A"], [2, "b", "B"]]);
    expect(m.players[0]!.deck.main).toEqual([{ name: "Test Bear", count: 4 }, { name: "Test Forest", count: 56, art: 4 }]);
    expect(m.players[0]!.deck.sideboard).toEqual([{ name: "Test Elf", count: 2 }]);
    expect(m.returnUrl).toMatch(new RegExp(`/matches/${mid}$`));
    expect(await db.select().from(s.queueEntry)).toEqual([]);
    expect((await p.playState(db, "a")).me?.match).toMatchObject({ id: mid, status: "starting", opponent: "B" });
    await expect(p.joinQueue(db, "b", "standard-ranked", decks.b!)).rejects.toThrow(/current match/);

    expect(await p.applyEvent(db, { type: "match_started", matchId: mid })).toBe(true);
    const g1 = { type: "game_ended" as const, matchId: mid, game: 1, winnerSeat: 2, reason: "game_loss", log: ["A attacks", "B wins"] };
    await p.applyEvent(db, g1);
    await p.applyEvent(db, g1);
    await p.applyEvent(db, { type: "game_ended", matchId: mid, game: 2, winnerSeat: 2, reason: "concede", log: [] });
    await expect(p.applyEvent(db, { type: "game_ended", matchId: mid, game: 3, winnerSeat: 7, reason: "concede", log: [] })).rejects.toThrow();
    await p.applyEvent(db, { type: "match_ended", matchId: mid, winnerSeat: 2, reason: "concede" });
    expect(await p.applyEvent(db, { type: "match_ended", matchId: "nope", winnerSeat: 1, reason: "concede" })).toBe(false);

    const view = await p.getMatch(db, mid);
    expect(view).toMatchObject({ status: "finished", winnerSeat: 2, endReason: "concede", source: "custom" });
    expect(view!.players.map((x) => [x.name, x.gamesWon, x.result, x.versionNo])).toEqual([["A", 0, "loss", 1], ["B", 2, "win", 1]]);
    expect(view!.games.map((g) => [g.gameNo, g.winnerSeat, g.log.length])).toEqual([[1, 2, 2], [2, 2, 0]]);
    expect(await p.matchHistory(db, "a")).toMatchObject([{ id: mid, result: "loss", gamesWon: 0, opponentGames: 2, opponent: "B" }]);
    expect((await p.playState(db, "a")).me?.match).toBeNull();
  });

  it("pairs the first two players in a queue", async () => {
    expect(await p.joinQueue(db, "a", "standard-ranked", decks.a!)).toBeNull();
    expect((await p.playState(db, "c")).queues["standard-ranked"]).toEqual({ waiting: 1, playing: 0 });
    await expect(p.joinQueue(db, "c", "standard-league", decks.c!)).rejects.toThrow(/Start a run/);
    const mid = await p.joinQueue(db, "b", "standard-ranked", decks.b!);
    expect(mid).toEqual(expect.any(String));
    expect(sent[0]!.players.map((x) => x.userId)).toEqual(["a", "b"]);
    expect(await db.select().from(s.queueEntry)).toEqual([]);
    expect((await p.getMatch(db, mid!))).toMatchObject({ source: "queue", queue: "standard-ranked", rated: true });
    expect((await p.playState(db, "c")).queues["standard-ranked"]).toEqual({ waiting: 0, playing: 2 });
    await expect(p.cancelMatch(db, "a", mid!)).rejects.toThrow(/can't be cancelled/);
    await p.concedeMatch(db, "a", mid!);
    const m = (await p.getMatch(db, mid!))!;
    expect(m).toMatchObject({ status: "finished", endReason: "concede" });
    expect(m.players.find((x) => x.userId === "a")!.result).toBe("loss");
  });

  it("aborts a match the game server refuses", async () => {
    await p.joinQueue(db, "a", "standard-ranked", decks.a!);
    failNext = true;
    const mid = await p.joinQueue(db, "b", "standard-ranked", decks.b!);
    expect(await p.getMatch(db, mid!)).toMatchObject({ status: "aborted", endReason: "server_error" });
  });

  it("challenges only the invited player", async () => {
    const gid = await p.createOpenGame(db, "a", { format: "standard", bestOf: 1, clock: "none", deckId: decks.a!, invite: "B" });
    expect((await p.playState(db, "c")).games).toEqual([]);
    expect((await p.playState(db, "b")).games).toMatchObject([{ id: gid, invited: "B" }]);
    await expect(p.joinOpenGame(db, "c", gid, { deckId: decks.c! })).rejects.toThrow(/another player/);
    await p.closeOpenGame(db, "b", gid);
    expect((await db.select().from(s.openGame).where(eq(s.openGame.id, gid)))[0]!.status).toBe("declined");
  });

  it("removes queue entries and open games of players who left the site", async () => {
    bus.resetBus();
    bus.join("b");
    await p.joinQueue(db, "a", "standard-ranked", decks.a!);
    await p.createOpenGame(db, "b", { format: "standard", bestOf: 1, clock: "10", deckId: decks.b! });
    await p.sweepAway(db, Date.now() + 61_000);
    expect(await db.select().from(s.queueEntry)).toEqual([]);
    expect((await p.playState(db, "c")).games).toHaveLength(1);
    expect((await p.playState(db, "c")).online.map((u) => u.id)).toEqual(["b"]);
    bus.leave("b");
  });
});
