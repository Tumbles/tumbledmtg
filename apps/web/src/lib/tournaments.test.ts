import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cardsFileSchema } from "@tbld/cards";
import fixture from "@tbld/cards/fixture";
import { addCopy, emptyDeck, toList, type DeckInput } from "@tbld/rules";
import { closeTestDb, resetTestDb } from "@/test/db";
import type { GameServerMatch } from "./game-server";
import { weeklyStarts, zonedTime } from "./tournaments";

const cards = cardsFileSchema.parse(fixture).cards;
const forest = cards.find((c) => c.name === "Test Forest")!;
const deckInput = (): DeckInput => {
  let s = emptyDeck("standard");
  s = addCopy(s, "Test Bear", { section: "main", category: null }, undefined, 4);
  s = addCopy(s, "Test Forest", { section: "main", category: null }, forest.basicVersions![1]!.picture, 56);
  return { name: "Bears", format: "standard", visibility: "private", description: "", list: toList(s) };
};

describe("weekly times", () => {
  it("reads the template time in Vancouver, summer and winter", () => {
    // New York has stable rules (the tz database changes Vancouver's)
    expect(zonedTime(2026, 11, 27, 18, 0, "America/New_York").toISOString()).toBe("2026-11-27T23:00:00.000Z");
    expect(zonedTime(2026, 7, 10, 18, 0, "America/New_York").toISOString()).toBe("2026-07-10T22:00:00.000Z");
    expect(zonedTime(2026, 11, 3, 18, 0, "America/New_York").toISOString()).toBe("2026-11-03T23:00:00.000Z");
  });
  it("finds the starts of a template within a window", () => {
    // Fridays 18:00 New York; the window is the 7 days after Sat 2026-11-28 12:00 UTC
    const from = Date.parse("2026-11-28T12:00:00Z");
    const starts = weeklyStarts(5, "18:00", from, from + 7 * 86_400_000, "America/New_York");
    expect(starts.map((d) => d.toISOString())).toEqual(["2026-12-04T23:00:00.000Z"]);
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("tournaments (needs TEST_DATABASE_URL)", () => {
  let db: Awaited<ReturnType<typeof resetTestDb>>;
  let s: typeof import("@/db/schema");
  let p: typeof import("./play");
  let T: typeof import("./tournaments");
  const sent: GameServerMatch[] = [];
  const decks: Record<string, string> = {};
  const ids = ["a", "b", "c", "d", "e"];
  const T0 = Date.now() + 3600_000;

  beforeAll(async () => {
    process.env.GAME_SERVER_SECRET = "test-secret";
    db = await resetTestDb();
    s = await import("@/db/schema");
    p = await import("./play");
    T = await import("./tournaments");
    (await import("./game-server")).setGameServer({ createMatch: async (m) => void sent.push(m), deleteMatch: async () => {} });
    await (await import("./card-import")).importCards(db, cards, { date: "2026-01-01", source: "import" });
    await db.insert(s.user).values([...ids, "org"].map((u) => ({ id: u, name: u, email: `${u}@x.test`, username: u, displayUsername: u.toUpperCase(), role: u === "org" ? "organiser" : null })));
    const { createDeck } = await import("./decks");
    for (const u of ids) decks[u] = await createDeck(db, u, deckInput());
    decks.a2 = await createDeck(db, "a", { ...deckInput(), name: "Bears 2" });
  });
  afterAll(closeTestDb);

  const make = async (name = "Weekly", startsAt = T0) => {
    const id = await T.createTournament(db, "org", { name, description: "", format: "standard", structure: "single_elim", seeding: "random", topCut: 0, swissRounds: null, startsAt: new Date(startsAt) });
    return id;
  };
  /** Ends a match: the first listed seat wins 2–0. */
  const finishMatch = async (matchId: string, winnerSeat: 1 | 2) => {
    await p.applyEvent(db, { type: "match_started", matchId });
    for (const g of [1, 2]) await p.applyEvent(db, { type: "game_ended", matchId, game: g, winnerSeat, reason: "game_loss", log: ["x"] });
    await p.applyEvent(db, { type: "match_ended", matchId, winnerSeat, reason: "game_loss" });
  };
  const roundMatches = async (tid: string, round: number) => (await db.select().from(s.match).where(eq(s.match.tournamentId, tid))).filter((m) => m.roundNo === round);

  it("only organisers create tournaments, and a weekly template creates each week's tournament once", async () => {
    await expect(T.createTournament(db, "a", { name: "x", description: "", format: "standard", structure: "single_elim", seeding: "random", topCut: 0, swissRounds: null, startsAt: new Date(T0) })).rejects.toThrow(/organisers/);
    const now = Date.parse("2026-11-28T12:00:00Z");
    await T.saveTemplate(db, "org", null, { name: "Weekly", description: "", format: "standard", weekday: 5, time: "18:00" }, now);
    expect(await T.createWeekly(db, now)).toBe(false);
    const weekly = await db.select().from(s.tournament).where(eq(s.tournament.kind, "weekly"));
    expect(weekly.map((t) => t.startsAt.toISOString())).toEqual([zonedTime(2026, 12, 4, 18, 0).toISOString()]);
    expect(weekly[0]).toMatchObject({ structure: "single_elim", seeding: "random", status: "upcoming" });
    await db.delete(s.tournament).where(eq(s.tournament.kind, "weekly"));
    await db.delete(s.tournamentTemplate);
  });

  it("registers with a deck, checks in, removes a missing player after a vote, and plays a 4-player bracket to the end", async () => {
    const tid = await make();
    await T.register(db, "a", tid, decks.a!, T0 - 7200_000);
    await expect(T.register(db, "a", tid, decks.a2!, T0 - 7200_000)).resolves.toBeUndefined(); // changing the deck is allowed
    for (const u of ["b", "c", "d", "e"]) await T.register(db, u, tid, decks[u]!, T0 - 7200_000);
    await expect(T.checkIn(db, "a", tid, T0 - 3600_000)).rejects.toThrow(/opens 30 minutes/);
    for (const u of ["a", "b", "c", "d"]) await T.checkIn(db, u, tid, T0 - 600_000);
    const view = await T.tournamentView(db, tid, "a", T0 - 600_000);
    expect(view!.me).toMatchObject({ registered: true, checkedIn: true, canChangeDeck: true });

    // At the start, "e" is missing: the tournament waits
    await T.advance(db, tid, T0 + 1000);
    expect((await T.tournamentView(db, tid, "a"))!.t.status).toBe("waiting");
    // 3 of 4 checked-in players vote (two thirds), but not before 2 minutes
    for (const u of ["a", "b", "c"]) await T.voteToStart(db, u, tid, T0 + 30_000);
    expect((await T.tournamentView(db, tid, "a"))!.t.status).toBe("waiting");
    await T.advance(db, tid, T0 + 125_000);
    const running = await T.tournamentView(db, tid, "a");
    expect(running!.t.status).toBe("running");
    expect(running!.players.find((x) => x.userId === "e")!.removed).toBe(true);
    // Every player's deck is published as it begins, as a new locked list; the removed player's is not
    const published = await db.select().from(s.deck).where(eq(s.deck.published, true));
    expect(published.map((d) => [d.ownerId, d.sourceDeckId, d.stars]).sort()).toEqual([["a", decks.a2, 0], ["b", decks.b, 0], ["c", decks.c, 0], ["d", decks.d, 0]]);
    expect(running!.players.filter((x) => x.userId !== "a" && !x.removed).every((x) => published.some((d) => d.id === x.deck!.id))).toBe(true);
    await expect(T.register(db, "a", tid, decks.a!, T0 + 130_000)).rejects.toThrow(/closed/);
    await expect(T.unregister(db, "a", tid)).rejects.toThrow(/started/);
    const { deckEventUse } = await import("./decks");
    expect(await deckEventUse(db, published[0]!.id)).toMatchObject({ kind: "tournament", id: tid, byEvent: true });

    // Round 1: two matches, rated, tournament source, with a ready countdown and sideboarding time
    const r1 = await roundMatches(tid, 1);
    expect(r1).toHaveLength(2);
    expect(r1[0]).toMatchObject({ source: "tournament", rated: true, bestOf: 3, clock: "22" });
    const mine = sent.filter((m) => r1.some((x) => x.id === m.matchId));
    expect(mine[0]).toMatchObject({ readySeconds: 300, sideboardSeconds: 120, clock: { seconds: 1320 }, bestOf: 3 });
    expect(r1.map((m) => m.id)).toContain(await p.activeMatchId(db, "a"));
    for (const m of r1) await finishMatch(m.id, 1);
    const now = Date.now();
    await T.advance(db, tid, now + 60_000);
    expect(await roundMatches(tid, 2)).toHaveLength(0); // 2 minutes after the last match ends
    await T.advance(db, tid, now + 180_000);
    const r2 = await roundMatches(tid, 2);
    expect(r2.map((m) => m.tableNo).sort()).toEqual([1, 2]); // the final and the 3rd-place match
    for (const m of r2) await finishMatch(m.id, 1);
    await T.advance(db, tid, now + 400_000);
    const done = await T.tournamentView(db, tid, "a");
    expect(done!.t.status).toBe("finished");
    const places = done!.players.filter((x) => !x.removed).map((x) => [x.placeLow, x.stars]);
    expect(places.map((x) => x[0]).sort()).toEqual([1, 2, 3, 4]);
    expect(done!.players.find((x) => x.placeLow === 1)!.stars).toBe(2);
    expect(done!.players.find((x) => x.placeLow === 4)!.stars).toBe(0);
    // Finishing publishes nothing more
    expect(await db.select().from(s.deck).where(eq(s.deck.published, true))).toHaveLength(4);
    const { getDeck } = await import("./decks");
    const winner = done!.players.find((x) => x.placeLow === 1)!;
    expect(await getDeck(db, winner.deck!.id, null, winner.deck!.versionNo)).not.toBeNull();
    const [d] = await db.select({ stars: s.deck.stars, published: s.deck.published }).from(s.deck).where(eq(s.deck.id, winner.deck!.id));
    expect(d!.stars).toBe(2);
    expect(d!.published).toBe(true); // the decks that played are now published, locked copies
    const [seat] = await db.select().from(s.matchPlayer).where(eq(s.matchPlayer.deckId, winner.deck!.id));
    expect(seat).toBeDefined();
  });

  it("makes exactly 3 players in a weekly tournament a round robin, and cancels with fewer than 3", async () => {
    const tid = await db.insert(s.tournament).values({ id: "wk3", kind: "weekly", name: "W3", format: "standard", structure: "single_elim", startsAt: new Date(T0) }).returning().then((r) => r[0]!.id);
    for (const u of ["a", "b", "c"]) await T.register(db, u, tid, decks[u]!, T0 - 7200_000);
    for (const u of ["a", "b", "c"]) await T.checkIn(db, u, tid, T0 - 60_000);
    await T.advance(db, tid, T0);
    expect((await T.tournamentView(db, tid, null))!.t).toMatchObject({ status: "running", structure: "round_robin" });
    let now = Date.now();
    for (let round = 1; round <= 3; round++) {
      const ms = await roundMatches(tid, round);
      expect(ms).toHaveLength(1);
      await finishMatch(ms[0]!.id, round === 2 ? 2 : 1);
      now += 300_000;
      await T.advance(db, tid, now);
    }
    const v = (await T.tournamentView(db, tid, null))!;
    expect(v.t.status).toBe("finished");
    expect(v.players.map((x) => x.placeLow)).toEqual([3, 3, 3]); // 1–1–1: everyone places 3rd, with no winner

    const two = await make("Too few", T0);
    for (const u of ["d", "e"]) { await T.register(db, u, two, decks[u]!, T0 - 7200_000); await T.checkIn(db, u, two, T0 - 60_000); }
    await T.advance(db, two, T0);
    expect((await T.tournamentView(db, two, null))!.t).toMatchObject({ status: "cancelled" });
  });

  it("an organiser can enter a result, and a swiss tournament pairs rounds and drops players", async () => {
    const id = await db.insert(s.tournament).values({ id: "sw", kind: "planned", name: "Swiss", format: "standard", structure: "swiss", startsAt: new Date(T0), swissRounds: 2 }).returning().then((r) => r[0]!.id);
    for (const u of ids) { await T.register(db, u, id, decks[u]!, T0 - 7200_000); await T.checkIn(db, u, id, T0 - 60_000); }
    await T.advance(db, id, T0);
    const r1 = await roundMatches(id, 1);
    expect(r1).toHaveLength(2); // five players: two matches and a bye
    const seats = await db.select().from(s.matchPlayer).where(eq(s.matchPlayer.matchId, r1[0]!.id));
    await T.setResult(db, "org", id, r1[0]!.id, seats[0]!.userId!, 2, 1);
    await finishMatch(r1[1]!.id, 2);
    const view = (await T.tournamentView(db, id, "org"))!;
    expect(view.rounds[0]!.pairings.filter((x) => !x.b)).toHaveLength(1);
    expect(view.standings!.map((x) => x.points).sort()).toEqual([0, 0, 0.5, 1, 1]);
    await expect(T.setResult(db, "a", id, r1[0]!.id, seats[0]!.userId!, 2, 0)).rejects.toThrow(/organisers/);
    const now = Date.now();
    await T.advance(db, id, now + 200_000);
    const r2 = await roundMatches(id, 2);
    expect(r2).toHaveLength(2);
    const first = new Set((await db.select().from(s.matchPlayer)).filter((x) => r1.some((m) => m.id === x.matchId)).map((x) => `${x.matchId}`));
    expect(first.size).toBe(2);
    await T.advance(db, id, now + 200_000);
    expect(await roundMatches(id, 3)).toHaveLength(0);
  });

  it("plays a double elimination to a best-of-5 Grand Final with a one-game head start", async () => {
    const id = await T.createTournament(db, "org", { name: "Double", description: "", format: "standard", structure: "double_elim", seeding: "random", topCut: 0, swissRounds: null, startsAt: new Date(T0) });
    for (const u of ids) await T.register(db, u, id, decks[u]!, T0 - 600_000);
    for (const u of ids) await T.checkIn(db, u, id, T0 - 600_000);
    let now = T0 + 1000;
    for (let round = 1; round <= 6; round++) {
      await T.advance(db, id, now);
      const ms = await roundMatches(id, round);
      if (round < 6) for (const m of ms) await finishMatch(m.id, 1);
      now += 600_000;
    }
    const [gf] = await roundMatches(id, 6);
    expect(gf).toMatchObject({ bestOf: 5, clock: "30", status: "starting" });
    expect(sent.find((m) => m.matchId === gf!.id)).toMatchObject({ bestOf: 5, wins: [1, 0], clock: { seconds: 1800 } });
    const seats = await db.select().from(s.matchPlayer).where(eq(s.matchPlayer.matchId, gf!.id));
    const second = seats.find((x) => x.seat === 2)!;
    await expect(T.setResult(db, "org", id, gf!.id, second.userId!, 3, 0)).rejects.toThrow(/one game win/);
    await T.setResult(db, "org", id, gf!.id, second.userId!, 3, 1);
    await T.advance(db, id, now);
    const v = (await T.tournamentView(db, id, null))!;
    expect(v.t.status).toBe("finished");
    expect(v.players.map((x) => x.placeLow)).toEqual([1, 2, 3, 4, 5]);
    expect(v.players[0]!.userId).toBe(second.userId);
  });

  it("makes the owner account an admin, and only admins set roles", async () => {
    await db.insert(s.user).values({ id: "owner", name: "Tumbles", email: "owner@x.test", username: "Tumbles", role: null });
    await T.ensureOwnerAdmin(db);
    expect(await T.isAdmin(db, "owner")).toBe(true);
    expect(await T.isOrganiser(db, "owner")).toBe(true);
    await T.setUserRole(db, "owner", "a", "organiser");
    expect(await T.isOrganiser(db, "a")).toBe(true);
    await expect(T.setUserRole(db, "a", "b", "organiser")).rejects.toThrow(/admins/);
    await expect(T.setUserRole(db, "owner", "tumbles", "")).rejects.toThrow(/owner/);
  });
});
