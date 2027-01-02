import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeTestDb, resetTestDb } from "@/test/db";
import type { Tab } from "./stats";

describe.skipIf(!process.env.TEST_DATABASE_URL)("player one / player two statistics (needs TEST_DATABASE_URL)", () => {
  let db: Awaited<ReturnType<typeof resetTestDb>>;
  let s: typeof import("@/db/schema");
  let p: typeof import("./play");
  let st: typeof import("./stats");

  beforeAll(async () => {
    db = await resetTestDb();
    s = await import("@/db/schema");
    p = await import("./play");
    st = await import("./stats");
    await db.insert(s.user).values([
      { id: "a", name: "a", email: "a@x.test" },
      // Signed in with Discord without sharing an email: a real player
      { id: "n", name: "n", email: "123@discord.tumbledmtg.invalid" },
      { id: "t", name: "t", email: "t@tumbledmtg.invalid" },
    ]);
    for (const id of ["d1", "d2"]) {
      await db.insert(s.deck).values({ id, ownerId: "a", name: id, format: "standard" });
      await db.insert(s.deckVersion).values({ deckId: id, versionNo: 1, categories: {}, entries: [], legal: true });
    }
  });
  afterAll(closeTestDb);

  async function game(id: string, user: string, gameNo: number, firstSeat: number, winnerSeat: number, emblems: string) {
    await db.insert(s.match).values({ id, format: "standard", bestOf: 3, clock: "none", source: "ai", status: "playing" }).onConflictDoNothing();
    const [v1, v2] = await db.select().from(s.deckVersion).orderBy(s.deckVersion.deckId);
    await db.insert(s.matchPlayer).values([{ matchId: id, seat: 1, userId: user, name: "p", deckId: "d1", deckVersionId: v1!.id }, { matchId: id, seat: 2, userId: null, name: "TumbleBot", deckId: "d2", deckVersionId: v2!.id }]).onConflictDoNothing();
    await p.applyEvent(db, { type: "game_ended", matchId: id, game: gameNo, winnerSeat, reason: "timeout", log: [], firstSeat, emblems });
  }

  const rows = (tabs: Tab[], name: string) => tabs.find((t) => t.name === name)!.rows;

  it("records games, starts a rules period when an emblem changes, and leaves test accounts out", async () => {
    await game("m1", "a", 1, 2, 2, "x");
    await game("m1", "a", 1, 2, 2, "x"); // a repeated event
    await game("m1", "a", 2, 1, 2, "x");
    await game("m2", "t", 1, 1, 1, "x");
    await game("m3", "a", 1, 1, 1, "y");
    await game("m7", "n", 1, 1, 1, "y");
    expect((await db.select().from(s.statsRulesPeriod)).length).toBe(2);
    const tabs = await st.sheetTabs(db);
    expect(rows(tabs, "Games").length).toBe(5);
    // Player One was seat 2 in the first game
    expect(rows(tabs, "Games")[1]!.slice(-2)).toEqual(["http://localhost:3000/decks/d2?v=1", "http://localhost:3000/decks/d1?v=1"]);
    const [first] = await db.select().from(s.gameStat).where(eq(s.gameStat.gameNo, 2));
    expect(first!.seat1Deck).toMatchObject({ name: "d1", main: null });
    // Games without an AI player come first, all zeros here
    const summary = rows(tabs, "Summary");
    const at = (title: string) => summary.findIndex((r) => r[0] === title);
    expect(at("GAMES WITHOUT TUMBLEBOT")).toBeLessThan(at("GAMES WITH TUMBLEBOT"));
    expect(summary.slice(0, at("GAMES WITH TUMBLEBOT"))).toContainEqual(["First recorded rules", "Players", "Human vs Human", 0, 0, 0, 0, 0, ""]);
    expect(rows(tabs, "Summary")).toContainEqual(["First recorded rules", "Players", "Human vs AI (AI went first)", 1, 1, 0, 0, 0, "100.0%"]);
    expect(rows(tabs, "Summary")).toContainEqual(["First recorded rules", "Sideboarding", "Post-sideboard", 1, 0, 1, 0, 0, "0.0%"]);
  });

  it("sends each new game for seven days, then once a day at 07:00 UTC", async () => {
    let sent = 0;
    const send = async () => { sent++; };
    const tick = (t: string) => st.statsTick(db, new Date(t), send, 7 * 86_400_000);
    expect(await tick("2027-01-01T12:00:00Z")).toBe(true);
    expect(await tick("2027-01-02T12:00:00Z")).toBe(false); // nothing new
    await game("m4", "a", 1, 1, 1, "y");
    expect(await tick("2027-01-02T12:00:15Z")).toBe(true);
    await game("m5", "a", 1, 1, 1, "y");
    expect(await tick("2027-01-08T11:00:00Z")).toBe(true); // still inside the seven days
    expect(await tick("2027-01-09T06:59:00Z")).toBe(false);
    expect(await tick("2027-01-09T07:00:00Z")).toBe(true);
    await game("m6", "a", 1, 1, 1, "y");
    expect(await tick("2027-01-09T12:00:00Z")).toBe(false);
    expect(sent).toBe(4);
  });
});
