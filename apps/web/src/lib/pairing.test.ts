import { describe, expect, it } from "vitest";
import * as P from "./pairing";

const done = (round: number, table: number, a: string, b: string | null, winner: string | null, gamesA = 2, gamesB = 0): P.Pairing =>
  ({ round, table, a, b, winner, done: true, gamesA, gamesB });
const play = (round: number, ps: P.NewPairing[], win: (p: P.NewPairing) => string | null) =>
  ps.map((p) => (p.b ? done(round, p.table, p.a, p.b, win(p), win(p) === p.a ? 2 : 1, win(p) === p.a ? 1 : 2) : done(round, p.table, p.a, null, p.a, 0, 0)));
const seq = (...xs: number[]) => () => (xs.shift() ?? 0);

describe("single elimination", () => {
  it("orders seeds and gives the top seeds byes", () => {
    expect(P.seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    expect(P.bracketRound1(["s1", "s2", "s3", "s4", "s5"])).toEqual([
      { table: 1, a: "s1", b: null }, { table: 2, a: "s4", b: "s5" }, { table: 3, a: "s2", b: null }, { table: 4, a: "s3", b: null },
    ]);
  });

  it("plays a 5-player bracket with a 3rd-place match and places everyone", () => {
    const seeds = ["s1", "s2", "s3", "s4", "s5"];
    const r1 = play(1, P.bracketRound1(seeds), (p) => p.b); // s5 beats s4
    const r2p = P.bracketNext(r1, 4);
    expect(r2p).toEqual([{ table: 1, a: "s1", b: "s5" }, { table: 2, a: "s2", b: "s3" }]);
    const r2 = play(2, r2p, (p) => p.a);
    const r3p = P.bracketNext(r2, 2);
    expect(r3p).toEqual([{ table: 1, a: "s1", b: "s2" }, { table: 2, a: "s5", b: "s3" }]);
    const r3 = play(3, r3p, (p) => p.b);
    const places = P.bracketPlaces([r1, r2, r3]);
    expect(Object.fromEntries(places)).toEqual({ s2: [1, 1], s1: [2, 2], s3: [3, 3], s5: [4, 4], s4: [5, 5] });
    expect(P.matchWinsOf("s1", [...r1, ...r2, ...r3])).toBe(1.5);
  });

  it("gives a bye when a match ended with no result, and shares the places of a round's losers", () => {
    const seeds = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const r1 = play(1, P.bracketRound1(seeds), (p) => (p.a === "d" ? null : p.a));
    const r2p = P.bracketNext(r1, 4);
    expect(r2p).toContainEqual({ table: 1, a: "a", b: null });
    const r2 = play(2, r2p, (p) => p.a);
    const r3 = play(3, P.bracketNext(r2, 2), (p) => p.a);
    const places = P.bracketPlaces([r1, r2, r3]);
    expect(places.get("h")).toEqual([4, 8]);
    expect(places.get("d")).toEqual([4, 8]);
    expect(places.get("e")).toEqual([4, 8]);
    expect(places.get("c")).toEqual([3, 3]);
  });
});

describe("round robin", () => {
  it("places three players at 1–1 all 3rd, and two tied players by their match", () => {
    const k = ["x", "y", "z"];
    const tie = [done(1, 1, "x", "y", "x"), done(2, 1, "x", "z", "z"), done(3, 1, "y", "z", "y")];
    expect(Object.fromEntries(P.roundRobinPlaces(k, tie))).toEqual({ x: [3, 3], y: [3, 3], z: [3, 3] });
    const clear = [done(1, 1, "x", "y", "x"), done(2, 1, "x", "z", "x"), done(3, 1, "y", "z", "z")];
    expect(Object.fromEntries(P.roundRobinPlaces(k, clear))).toEqual({ x: [1, 1], z: [2, 2], y: [3, 3] });
  });
});

describe("Swiss", () => {
  it("pairs within point groups without rematches, and gives the bye to the lowest player without one", () => {
    const keys = ["a", "b", "c", "d", "e"];
    const r1p = P.swissPair(P.swissStandings(keys, []), [], true);
    expect(r1p).toEqual([{ table: 1, a: "a", b: "c" }, { table: 2, a: "b", b: "d" }, { table: 3, a: "e", b: null }]);
    const r1 = play(1, r1p, (p) => p.a);
    const rows = P.swissStandings(keys, r1);
    expect(rows.map((r) => [r.key, r.points])).toEqual([["a", 1], ["b", 1], ["e", 0.5], ["c", 0], ["d", 0]]);
    const r2p = P.swissPair(rows, r1, false, seq(0, 0, 0, 0));
    const pairs = r2p.filter((p) => p.b).map((p) => [p.a, p.b].sort().join(""));
    expect(pairs).not.toContain("ac");
    expect(pairs).not.toContain("bd");
    expect(r2p.find((p) => !p.b)?.a).not.toBe("e");
  });

  it("breaks ties by opponents' match-win, game-win, then opponents' game-win percentage", () => {
    const ps = [done(1, 1, "a", "b", "a", 2, 0), done(1, 2, "c", "d", "c", 2, 1), done(2, 1, "a", "c", "a"), done(2, 2, "b", "d", "b")];
    const rows = P.swissStandings(["a", "b", "c", "d"], ps);
    expect(rows.map((r) => r.key)).toEqual(["a", "b", "c", "d"]);
    expect(rows[0]!.omw).toBeCloseTo(0.5);
  });
});

describe("stars", () => {
  it("follows the architecture table and its two rules", () => {
    expect(P.starsFor(5, 1, 1, 2)).toBe(2);
    expect(P.starsFor(8, 1, 1, 3)).toBe(3);
    expect(P.starsFor(8, 2, 2, 2)).toBe(2);
    expect(P.starsFor(16, 1, 1, 4)).toBe(5);
    expect(P.starsFor(16, 3, 4, 3)).toBe(2);
    expect(P.starsFor(24, 2, 2, 4)).toBe(4);
    expect(P.starsFor(32, 2, 2, 4)).toBe(4);
    expect(P.starsFor(8, 2, 2, 1.5)).toBe(0);
    expect(P.starsFor(3, 3, 3, 1)).toBe(0);
  });
});
