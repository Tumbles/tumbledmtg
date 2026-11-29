import { describe, expect, it } from "vitest";
import { GLICKO, grow, growRd, newPlayer, playMatch, shown, update } from "./glicko";

describe("Glicko-2", () => {
  it("reproduces the published worked example (with the original step 6)", () => {
    const me = { rating: 1500, rd: 200, volatility: 0.06 };
    const next = update(me, [
      { opponent: { rating: 1400, rd: 30, volatility: 0.06 }, score: 1 },
      { opponent: { rating: 1550, rd: 100, volatility: 0.06 }, score: 0 },
      { opponent: { rating: 1700, rd: 300, volatility: 0.06 }, score: 0 },
    ], GLICKO, true);
    expect(next.rating).toBeCloseTo(1464.06, 1);
    expect(next.rd).toBeCloseTo(151.52, 1);
    expect(next.volatility).toBeCloseTo(0.05999, 4);
  });

  it("shows 800 for a new player, and rewards a win against an equal player", () => {
    expect(shown(newPlayer())).toBe(800);
    const [w, l] = playMatch(newPlayer(), newPlayer(), 1);
    expect(w.rating).toBeGreaterThan(1500);
    expect(l.rating).toBeLessThan(1500);
    expect(w.rating - 1500).toBeCloseTo(1500 - l.rating, 6);
    expect(w.rd).toBeLessThan(350);
    expect(shown(w)).toBeGreaterThan(800);
  });

  it("a draw between equal players changes only the uncertainty", () => {
    const [a] = playMatch(newPlayer(), newPlayer(), 0.5);
    expect(a.rating).toBeCloseTo(1500, 6);
    expect(a.rd).toBeLessThan(350);
  });

  it("grows uncertainty with time, up to the maximum", () => {
    const p = { rating: 1600, rd: 60, volatility: 0.06 };
    expect(growRd(p, 0)).toBeCloseTo(60, 6);
    expect(growRd(p, 90 * 86_400_000)).toBeGreaterThan(60);
    expect(growRd(p, 90 * 86_400_000)).toBeLessThan(350);
    expect(growRd(p, 1e6 * 86_400_000)).toBe(350);
    // The shown rating of a player with RD 60 drops by roughly 110 points over 90 days (spec)
    const drop = shown(p) - shown(grow(p, 90 * 86_400_000));
    expect(drop).toBeGreaterThan(90);
    expect(drop).toBeLessThan(130);
  });
});
