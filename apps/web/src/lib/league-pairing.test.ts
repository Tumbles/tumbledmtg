import { describe, expect, it } from "vitest";
import { meetingsOf, pairWaiting, type Waiting } from "./league-pairing";

const w = (runId: string, userId: string, since: number): Waiting => ({ runId, userId, since });
const m = (r1: string, u1: string, r2: string, u2: string) => [{ runId: r1, userId: u1 }, { runId: r2, userId: u2 }] as [{ runId: string; userId: string }, { runId: string; userId: string }];
const ids = (pairs: [Waiting, Waiting][]) => pairs.map(([a, b]) => `${a.runId}-${b.runId}`);
const MIN = 60_000;

describe("league pairing", () => {
  it("pairs the player who waited longest with the next new opponent", () => {
    const h = meetingsOf([]);
    expect(ids(pairWaiting([w("r3", "u3", 3), w("r1", "u1", 1), w("r2", "u2", 2)], h, 10))).toEqual(["r1-r2"]);
  });

  it("skips opponents already met and pairs the longest waiter with a new opponent", () => {
    const h = meetingsOf([m("r1", "u1", "r2", "u2")]);
    expect(ids(pairWaiting([w("r1", "u1", 1), w("r2", "u2", 2), w("r3", "u3", 3)], h, 10))).toEqual(["r1-r3"]);
  });

  it("never pairs a player with themselves, and a later run of a met player is a new opponent", () => {
    const h = meetingsOf([m("r1", "u1", "r2", "u2")]);
    expect(pairWaiting([w("r5", "u1", 1), w("r6", "u1", 2)], h, 10)).toEqual([]);
    expect(ids(pairWaiting([w("r5", "u1", 1), w("r2", "u2", 2)], h, 10))).toEqual(["r5-r2"]);
  });

  it("lets runs that have met play again only after both waited 5 minutes", () => {
    const h = meetingsOf([m("r1", "u1", "r2", "u2")]);
    expect(pairWaiting([w("r1", "u1", 0), w("r2", "u2", 0)], h, 4 * MIN)).toEqual([]);
    expect(ids(pairWaiting([w("r1", "u1", 0), w("r2", "u2", 2 * MIN)], h, 6 * MIN))).toEqual([]);
    expect(ids(pairWaiting([w("r1", "u1", 0), w("r2", "u2", 0)], h, 5 * MIN))).toEqual(["r1-r2"]);
  });

  it("does not repeat while a new opponent is waiting", () => {
    const h = meetingsOf([m("r1", "u1", "r2", "u2")]);
    expect(ids(pairWaiting([w("r1", "u1", 0), w("r2", "u2", 0), w("r3", "u3", 9 * MIN)], h, 10 * MIN))).toEqual(["r1-r3"]);
  });

  it("allows each run one repeat match", () => {
    const once = meetingsOf([m("r1", "u1", "r2", "u2"), m("r1", "u1", "r2", "u2")]);
    expect(once.repeats("r1")).toBe(1);
    expect(pairWaiting([w("r1", "u1", 0), w("r2", "u2", 0)], once, 99 * MIN)).toEqual([]);
    // r1 has used its repeat against r2, so it can't repeat against r3 either
    const used = meetingsOf([m("r1", "u1", "r2", "u2"), m("r1", "u1", "r2", "u2"), m("r1", "u1", "r3", "u3")]);
    expect(pairWaiting([w("r1", "u1", 0), w("r3", "u3", 0)], used, 99 * MIN)).toEqual([]);
  });

  it("caps two players at 3 matches in a league, across runs", () => {
    const h = meetingsOf([m("r1", "u1", "r2", "u2"), m("r3", "u1", "r4", "u2"), m("r5", "u1", "r6", "u2")]);
    expect(pairWaiting([w("r7", "u1", 0), w("r8", "u2", 0)], h, 99 * MIN)).toEqual([]);
  });
});
