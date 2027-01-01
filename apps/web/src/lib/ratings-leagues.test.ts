import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cardsFileSchema } from "@tbld/cards";
import fixture from "@tbld/cards/fixture";
import { addCopy, emptyDeck, toList, type DeckInput } from "@tbld/rules";
import { closeTestDb, resetTestDb } from "@/test/db";
import type { GameServerMatch } from "./game-server";

const cards = cardsFileSchema.parse(fixture).cards;
const forest = cards.find((c) => c.name === "Test Forest")!;
const deckInput = (name = "Bears"): DeckInput => {
  let s = emptyDeck("standard");
  s = addCopy(s, "Test Bear", { section: "main", category: null }, undefined, 4);
  s = addCopy(s, "Test Forest", { section: "main", category: null }, forest.basicVersions![1]!.picture, 56);
  return { name, format: "standard", visibility: "private", description: "", list: toList(s) };
};
const MIN = 60_000;

describe.skipIf(!process.env.TEST_DATABASE_URL)("ratings, ladder and leagues (needs TEST_DATABASE_URL)", () => {
  let db: Awaited<ReturnType<typeof resetTestDb>>;
  let s: typeof import("@/db/schema");
  let p: typeof import("./play");
  let R: typeof import("./ratings");
  let L: typeof import("./leagues");
  const sent: GameServerMatch[] = [];
  const decks: Record<string, string> = {};
  const users = ["a", "b", "c", "d", "e"];

  /** Ends a match: the given seat wins 2–0. */
  const finish = async (matchId: string, winnerSeat: 1 | 2) => {
    await p.applyEvent(db, { type: "match_started", matchId });
    for (const g of [1, 2]) await p.applyEvent(db, { type: "game_ended", matchId, game: g, winnerSeat, reason: "game_loss", log: [] });
    await p.applyEvent(db, { type: "match_ended", matchId, winnerSeat, reason: "game_loss" });
  };
  const reset = async () => {
    await db.update(s.match).set({ status: "aborted" }).where(eq(s.match.status, "starting"));
    await db.update(s.match).set({ status: "aborted" }).where(eq(s.match.status, "playing"));
    await db.delete(s.queueEntry);
    await db.delete(s.leagueRun);
    sent.length = 0;
  };
  const ranked = async (a: string, b: string, winnerSeat: 1 | 2) => {
    await p.joinQueue(db, a, "standard-ranked", decks[a]!);
    const mid = (await p.joinQueue(db, b, "standard-ranked", decks[b]!))!;
    await finish(mid, winnerSeat);
    return mid;
  };

  beforeAll(async () => {
    process.env.GAME_SERVER_SECRET = "test-secret";
    db = await resetTestDb();
    s = await import("@/db/schema");
    p = await import("./play");
    R = await import("./ratings");
    L = await import("./leagues");
    (await import("./game-server")).setGameServer({ createMatch: async (m) => void sent.push(m), deleteMatch: async () => {} });
    await (await import("./card-import")).importCards(db, cards, { date: "2026-01-01", source: "import" });
    await db.insert(s.user).values(users.map((u) => ({ id: u, name: u, email: `${u}@x.test`, username: u, displayUsername: u.toUpperCase() })));
    const { createDeck } = await import("./decks");
    for (const u of users) decks[u] = await createDeck(db, u, deckInput());
  });
  afterAll(closeTestDb);

  // ── Ratings ────────────────────────────────────────────────────────────

  it("rates ranked matches, shows before and after, and keeps custom games out", async () => {
    const mid = await ranked("a", "b", 1);
    const seats = await db.select().from(s.matchPlayer).where(eq(s.matchPlayer.matchId, mid)).orderBy(s.matchPlayer.seat);
    // The queue puts the player who waited longest first: "a" is seat 1 and won
    expect(seats.map((x) => [x.userId, x.shownBefore])).toEqual([["a", 800], ["b", 800]]);
    expect(seats[0]!.shownAfter!).toBeGreaterThan(800);
    expect(seats[1]!.shownAfter!).toBeLessThan(800);
    const view = await p.getMatch(db, mid);
    expect(view!.players.map((x) => x.shownAfter)).toEqual(seats.map((x) => x.shownAfter));

    const gid = await p.createOpenGame(db, "c", { format: "standard", bestOf: 1, clock: "10", deckId: decks.c! });
    const cm = await p.joinOpenGame(db, "d", gid, { deckId: decks.d! });
    await finish(cm, 1);
    expect(await db.select().from(s.rating).where(eq(s.rating.userId, "c"))).toEqual([]);

    const rows = await R.ladder(db, "standard");
    expect(rows.map((r) => [r.userId, r.place, r.wins, r.losses])).toEqual([["a", 1, 1, 0], ["b", 2, 0, 1]]);
    expect(rows[0]!.rating).toBe(seats[0]!.shownAfter);
    expect((await R.playerRatings(db, "b", ["standard"]))[0]).toMatchObject({ place: 2 });
    expect((await R.playerRatings(db, "e", ["standard"]))[0]).toEqual({ format: "standard", rating: null, place: null });
  });

  it("drops players from the ladder 90 days after their last rated match, and lowers the shown rating meanwhile", async () => {
    const now = Date.now();
    expect(await R.ladder(db, "standard", now + 91 * 86_400_000)).toEqual([]);
    const [now0, later] = [(await R.ladder(db, "standard", now))[0]!.rating, (await R.ladder(db, "standard", now + 30 * 86_400_000))[0]!.rating];
    expect(later).toBeLessThan(now0);
  });

  it("adds each match to the ratings, and a rebuild gives the same ratings and before/after values", async () => {
    await ranked("c", "a", 2);
    await ranked("b", "c", 1);
    await ranked("d", "a", 1);
    const snapshot = async () => ({
      ratings: (await db.select().from(s.rating).orderBy(s.rating.playerKey)).map((r) => [r.playerKey, r.rating, r.rd, r.volatility, r.wins, r.losses]),
      shown: (await db.select({ id: s.matchPlayer.matchId, seat: s.matchPlayer.seat, b: s.matchPlayer.shownBefore, a: s.matchPlayer.shownAfter }).from(s.matchPlayer)).sort((x, y) => x.id.localeCompare(y.id) || x.seat - y.seat),
    });
    const before = await snapshot();
    await R.recomputeRatings(db);
    const after = await snapshot();
    expect(after.shown).toEqual(before.shown);
    expect(after.ratings.length).toBe(before.ratings.length);
    for (const [i, r] of after.ratings.entries()) for (const j of [1, 2, 3]) expect(r[j] as number).toBeCloseTo(before.ratings[i]![j] as number, 6);
    expect(after.ratings.map((r) => r[0])).toEqual(["u:a", "u:b", "u:c", "u:d"]);
  });

  it("seeds a tournament by rating, unrated players last", async () => {
    const T = await import("./tournaments");
    const T0 = Date.now() + 3600_000;
    const tid = await db.insert(s.tournament).values({ id: "seeded", kind: "planned", name: "Seeded", format: "standard", structure: "single_elim", seeding: "rating", startsAt: new Date(T0) }).returning().then((r) => r[0]!.id);
    await db.insert(s.user).values({ id: "org", name: "org", email: "org@x.test", username: "org", role: "organiser" });
    for (const u of ["e", "c", "a", "b", "d"]) { await T.register(db, u, tid, decks[u]!, T0 - 7200_000); await T.checkIn(db, u, tid, T0 - 600_000); }
    await T.advance(db, tid, T0 + 1000);
    const players = await db.select().from(s.tournamentPlayer).where(eq(s.tournamentPlayer.tournamentId, tid));
    const order = players.sort((x, y) => x.seed! - y.seed!).map((x) => x.userId);
    const ladder = (await R.ladder(db, "standard")).map((r) => r.userId);
    expect(order.slice(0, 4)).toEqual(ladder);
    expect(order[4]).toBe("e");
    await reset();
  });

  // ── Old Challonge matches ──────────────────────────────────────────────

  it("imports old Challonge matches as rated matches, draws included, and moves them to an account when linked", async () => {
    const { importChallongeMatches, linkLegacyPlayer, parseScores } = await import("./legacy-matches");
    expect(parseScores("2-1", 1)).toEqual([2, 1]);
    expect(parseScores("2-0,1-2", null)).toEqual([3, 2]);
    expect(parseScores("", 2)).toEqual([0, 1]);

    await db.insert(s.legacyUser).values({ id: "old-x", discordId: "1", username: "Xavier" });
    await db.insert(s.tournament).values({ id: "challonge-77", kind: "legacy", name: "Old Cup", format: "standard", structure: "legacy", status: "finished", startsAt: new Date("2021-03-01T18:00:00Z"), finishedAt: new Date("2021-03-01T22:00:00Z") });
    await db.insert(s.tournamentPlayer).values([
      { tournamentId: "challonge-77", name: "Xavier#1", legacyUserId: "old-x" },
      { tournamentId: "challonge-77", name: "Yolanda#2" },
      { tournamentId: "challonge-77", name: "Zed#3", userId: "e" },
    ]);
    const participants = [{ id: 1, name: "Xavier#1" }, { id: 2, name: "Yolanda#2" }, { id: 3, name: "Zed#3" }, { id: 4, name: "Ghost" }];
    const matches = [
      { id: 10, state: "complete", player1_id: 1, player2_id: 2, winner_id: 1, scores_csv: "2-1", round: 1, completed_at: "2021-03-01T19:00:00Z" },
      { id: 11, state: "complete", player1_id: 3, player2_id: 1, winner_id: null, scores_csv: "1-1", round: 2, completed_at: "2021-03-01T20:00:00Z" },
      { id: 12, state: "complete", player1_id: 2, player2_id: null, winner_id: 2, scores_csv: null, round: 2, completed_at: null },
      { id: 13, state: "open", player1_id: 3, player2_id: 2, winner_id: null, scores_csv: null, round: 3, completed_at: null },
    ];
    const r = await importChallongeMatches(db, 77, participants, matches);
    expect(r).toMatchObject({ added: 2, skipped: 2, unknownPlayers: ["Ghost"] });
    expect(await importChallongeMatches(db, 77, participants, matches)).toMatchObject({ added: 0, skipped: 4 });
    await R.recomputeRatings(db);

    const m11 = (await p.getMatch(db, "challonge-77-11"))!;
    expect(m11).toMatchObject({ legacy: true, rated: true, winnerSeat: null, tournamentName: "Old Cup", status: "finished" });
    expect(m11.players.map((x) => [x.name, x.userId, x.result, x.deckId])).toEqual([["Zed#3", "e", "draw", null], ["Xavier#1", null, "draw", null]]);
    const ratings = await db.select().from(s.rating).orderBy(s.rating.playerKey);
    expect(ratings.map((x) => x.playerKey)).toContain("l:lp-old-x");
    expect(ratings.map((x) => x.playerKey)).toContain("l:ln-yolanda#2");
    const xavier = ratings.find((x) => x.playerKey === "l:lp-old-x")!;
    expect([xavier.wins, xavier.losses, xavier.draws]).toEqual([1, 0, 1]);
    // Old players aren't on the ladder (no account, and their last match is long ago)
    expect((await R.ladder(db, "standard")).map((x) => x.userId)).not.toContain("l:lp-old-x");
    // Old uncertainty grows to its maximum by now, so the shown rating is about 800 + (rating - 1500)
    expect(R.shownAt(xavier)).toBeLessThanOrEqual(Math.round(xavier.rating - 2 * 349));
    expect(R.shownAt(xavier)).toBeGreaterThanOrEqual(Math.round(xavier.rating - 2 * 350) - 1);

    // The old account is claimed: matches and ratings move to the new account
    await db.insert(s.user).values({ id: "x", name: "x", email: "x@x.test", username: "xavier" });
    await linkLegacyPlayer(db, "lp-old-x", "x");
    expect((await p.matchHistory(db, "x")).map((h) => [h.id, h.result, h.tournamentName, h.gamesWon, h.opponentGames]).sort())
      .toEqual([["challonge-77-10", "win", "Old Cup", 2, 1], ["challonge-77-11", "draw", "Old Cup", 1, 1]]);
    expect((await db.select().from(s.rating).where(eq(s.rating.userId, "x")))[0]).toMatchObject({ playerKey: "u:x", wins: 1, draws: 1 });
    expect((await db.select().from(s.tournamentPlayer).where(eq(s.tournamentPlayer.legacyUserId, "old-x")))[0]!.userId).toBe("x");
  });

  // ── Leagues ────────────────────────────────────────────────────────────

  it("starts a run, pairs two runs, records a league match without rating it, and counts wins", async () => {
    await reset();
    await expect(p.joinQueue(db, "a", "standard-league", decks.a!)).rejects.toThrow(/Start a run/);
    expect(await L.startRun(db, "a", decks.a!)).toBeNull();
    await expect(L.startRun(db, "a", decks.a!)).rejects.toThrow(/already have a run/);
    expect((await p.playState(db, "a")).me).toMatchObject({ leagueRun: { deckName: "Bears", wins: 0, losses: 0 }, queue: { id: "standard-league" } });
    expect((await p.playState(db, "c")).queues["standard-league"]).toEqual({ waiting: 1, playing: 0 });

    const mid = (await L.startRun(db, "b", decks.b!))!;
    expect(mid).toEqual(expect.any(String));
    expect(sent.at(-1)).toMatchObject({ matchId: mid, bestOf: 3, clock: { seconds: 1320 } });
    const m = (await db.select().from(s.match).where(eq(s.match.id, mid)))[0]!;
    expect(m).toMatchObject({ source: "league", queue: "standard-league", rated: false, bestOf: 3 });
    expect((await db.select().from(s.matchPlayer).where(eq(s.matchPlayer.matchId, mid))).every((x) => x.leagueRunId)).toBe(true);

    const ratingsBefore = (await db.select().from(s.rating)).length;
    await finish(mid, 1);
    expect(await db.select().from(s.rating)).toHaveLength(ratingsBefore);
    const runs = await db.select().from(s.leagueRun).orderBy(s.leagueRun.userId);
    expect(runs.map((r) => [r.userId, r.wins, r.losses, r.status])).toEqual([["a", 1, 0, "active"], ["b", 0, 1, "active"]]);
  });

  it("pairs new opponents first, lets met runs repeat after 5 minutes, and ends a run at 5 matches with a public deck and a trophy", async () => {
    const t0 = Date.now();
    const [ra, rb] = await db.select().from(s.leagueRun).orderBy(s.leagueRun.userId);
    // "c" has a new run: "a" (waiting longest) is paired with the new opponent, not with "b"
    await L.joinLeagueQueue(db, "a", t0);
    await L.joinLeagueQueue(db, "b", t0 + 1000);
    expect(await db.select().from(s.queueEntry)).toHaveLength(2); // a and b have met: no new pairing, repeat must wait
    const mid = await L.startRun(db, "c", decks.c!, t0 + 2000);
    expect(mid).toEqual(expect.any(String));
    const first = (await db.select().from(s.matchPlayer).where(eq(s.matchPlayer.matchId, mid!))).map((x) => x.userId).sort();
    expect(first).toEqual(["a", "c"]);
    // "b" keeps waiting while "a" beats "c"; when "a" rejoins, a and b can only repeat once both have waited 5 minutes
    await finish(mid!, 1);
    await L.joinLeagueQueue(db, "a", t0 + 6 * MIN);
    await L.leagueTick(db, t0 + 6 * MIN);
    expect(await db.select().from(s.queueEntry)).toHaveLength(2); // a has only just joined
    await L.leagueTick(db, t0 + 12 * MIN);
    expect(await db.select().from(s.queueEntry)).toHaveLength(0);
    const rep = (await db.select().from(s.match).where(eq(s.match.source, "league"))).sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime()).at(-1)!;
    await finish(rep.id, 1); // seat 1 is the player who waited longest (b); b beats a
    const runs = await db.select().from(s.leagueRun).orderBy(s.leagueRun.userId);
    expect(runs.map((r) => [r.userId, r.wins, r.losses])).toEqual([["a", 2, 1], ["b", 1, 1], ["c", 0, 1]]);
    expect(ra!.id).not.toBe(rb!.id);
  });

  it("ends a run after 5 matches, publishes its deck, and gives a trophy for 5–0", async () => {
    await reset();
    const { getDeck } = await import("./decks");
    const { createDeck } = await import("./decks");
    const fresh = await createDeck(db, "d", deckInput("Fresh")); // d's other deck is public through the tournament it played
    await L.startRun(db, "d", fresh);
    const [run] = await db.select().from(s.leagueRun);
    await db.update(s.leagueRun).set({ wins: 4 }).where(eq(s.leagueRun.id, run!.id));
    expect(await getDeck(db, fresh, "c")).toBeNull(); // hidden while the run is in progress
    const mid = (await L.startRun(db, "e", decks.e!))!;
    const seats = await db.select().from(s.matchPlayer).where(eq(s.matchPlayer.matchId, mid)).orderBy(s.matchPlayer.seat);
    await finish(mid, seats[0]!.userId === "d" ? 1 : 2);
    const [done] = await db.select().from(s.leagueRun).where(eq(s.leagueRun.userId, "d"));
    expect(done).toMatchObject({ status: "ended", endReason: "complete", wins: 5, losses: 0 });
    // The run now points at a published, locked copy; the personal deck stays private and editable
    expect(done!.deckId).not.toBe(fresh);
    const starsOf = async (id: string) => (await db.select({ stars: s.deck.stars }).from(s.deck).where(eq(s.deck.id, id)))[0]!.stars;
    expect(await starsOf(done!.deckId)).toBe(3);
    expect(await getDeck(db, done!.deckId, "c")).toMatchObject({ published: true, sourceDeckId: fresh, versionNo: 1 });
    expect(await getDeck(db, fresh, "c")).toBeNull();
    const seatsAfter = await db.select().from(s.matchPlayer).where(eq(s.matchPlayer.leagueRunId, done!.id));
    expect(seatsAfter.every((x) => x.deckId === done!.deckId)).toBe(true);
    expect(await L.myRun(db, "d")).toBeNull();
    // A second run with the list just published gets an entry of its own, with no stars
    await L.startRun(db, "d", done!.deckId);
    const again = (await L.myRun(db, "d"))!;
    await db.update(s.leagueRun).set({ wins: 1 }).where(eq(s.leagueRun.id, again.id));
    await L.retireRun(db, "d");
    const [second] = await db.select().from(s.leagueRun).where(eq(s.leagueRun.id, again.id));
    expect(second!.deckId).not.toBe(done!.deckId);
    expect([await starsOf(second!.deckId), await starsOf(done!.deckId)]).toEqual([0, 3]);
    expect(await getDeck(db, second!.deckId, null)).toMatchObject({ published: true, sourceDeckId: fresh });
    await db.delete(s.leagueRun).where(eq(s.leagueRun.id, again.id));
    expect(await L.deckTrophies(db, done!.deckId, 1)).toEqual([L.leagueMonth()]);

    const view = await L.leagueView(db, L.leagueMonth());
    // d: a finished 5–0 run is 5 points; e: 1 loss, 0 points, still has a run in progress
    expect(view.standings.map((x) => [x.userId, x.place, x.points, x.runs, x.wins, x.losses, x.trophies])).toEqual([["d", 1, 5, 1, 5, 0, 1], ["e", 2, 0, 1, 0, 1, 0]]);
    expect((await L.playerLeagues(db, "d"))[0]).toMatchObject({ month: L.leagueMonth(), place: 1, points: 5, runs: 1, trophies: 1 });
    expect(await L.leagueMonths(db)).toEqual([L.leagueMonth()]);
  });

  it("retires runs: one with no matches vanishes, one with matches ends, and not during a match", async () => {
    await reset();
    await L.startRun(db, "a", decks.a!);
    await L.retireRun(db, "a");
    expect(await db.select().from(s.leagueRun)).toEqual([]);
    expect(await db.select().from(s.queueEntry)).toEqual([]);
    await expect(L.retireRun(db, "a")).rejects.toThrow(/no run/);

    await L.startRun(db, "a", decks.a!);
    const mid = (await L.startRun(db, "b", decks.b!))!;
    await expect(L.retireRun(db, "a")).rejects.toThrow(/current match/);
    await finish(mid, 1);
    await L.retireRun(db, "a");
    expect((await db.select().from(s.leagueRun).where(eq(s.leagueRun.userId, "a")))[0]).toMatchObject({ status: "ended", endReason: "retired", wins: 1 });
  });

  it("closes runs at the end of the month, but not a run with a match in progress", async () => {
    await reset();
    await L.startRun(db, "a", decks.a!);
    const mid = (await L.startRun(db, "b", decks.b!))!;
    await L.startRun(db, "c", decks.c!); // waiting
    await db.update(s.leagueRun).set({ month: "2020-01" });
    await L.closeDueRuns(db);
    // c waited with no matches: deleted. a and b are in a match: still active
    expect((await db.select().from(s.leagueRun)).map((r) => [r.userId, r.status]).sort()).toEqual([["a", "active"], ["b", "active"]]);
    expect(await db.select().from(s.queueEntry)).toEqual([]);
    await finish(mid, 2);
    expect((await db.select().from(s.leagueRun).orderBy(s.leagueRun.userId)).map((r) => [r.userId, r.status, r.endReason, r.wins, r.losses]))
      .toEqual([["a", "ended", "month_end", 0, 1], ["b", "ended", "month_end", 1, 0]]);
    await expect(p.joinQueue(db, "a", "standard-league", decks.a!)).rejects.toThrow(/Start a run/);
    expect((await L.leagueView(db, "2020-01")).standings.map((x) => [x.userId, x.points])).toEqual([["a", 0], ["b", 0]]); // b's one win earns nothing: a finished run needs 3 wins
  });

  it("works out the league month in Pacific time", () => {
    expect(L.leagueMonth(Date.parse("2026-12-01T07:30:00Z"))).toBe("2026-11"); // still 30 Nov in the evening, Pacific
    expect(L.leagueMonth(Date.parse("2026-12-01T09:30:00Z"))).toBe("2026-12");
    expect(L.monthLabel("2026-11")).toBe("November 2026");
  });
});
