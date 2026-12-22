import { describe, expect, it } from "vitest";
import { scaled, solve, type SolverDeck, type SolverPick } from "./solver";

const deck = (...cards: number[]): SolverDeck => ({ cards: Int32Array.from(cards), amounts: Float64Array.from(cards, () => 1) });
// Card 0 is in every deck; the others tell the decks apart.
const decks = [deck(0, 1), deck(0, 2), deck(0, 3), deck(0, 4)];
const pick = (hi: number, lo: number, weight = 1, trait = 0): SolverPick => ({ weight, hi: { trait, deck: hi }, lo: { trait, deck: lo } });
const scores = (picks: SolverPick[], trait = 0) => {
  const s = solve(decks, 5, 2, picks);
  return decks.map((_, d) => Math.round(100 * scaled(s.raw[trait]![d]!, s.top[trait]!)));
};

describe("trait solver", () => {
  it("leaves everything at 0 without comparisons, and never scores a card all decks share", () => {
    expect(scores([])).toEqual([0, 0, 0, 0]);
    expect(solve(decks, 5, 2, [pick(0, 1)]).weights[0]![0]).toBe(0);
  });
  it("spaces a chain out from 0 to 100", () => {
    expect(scores([pick(0, 1), pick(1, 2)])).toEqual([100, 50, 0, 0]);
  });
  it("ignores weights and repeats while nothing conflicts", () => {
    const base = scores([pick(0, 1), pick(1, 2)]);
    expect(scores([pick(0, 1, 0.1), pick(1, 2, 10)])).toEqual(base);
    expect(scores([pick(0, 1), pick(0, 1), pick(0, 1), pick(1, 2)])).toEqual(base);
  });
  it("lets the heavier side win a conflict, with one 2x equal to two 1x", () => {
    const [a, b] = scores([pick(0, 1, 10), pick(1, 0, 1)]);
    expect(a!).toBeGreaterThan(b!);
    expect(scores([pick(0, 1, 2), pick(1, 0, 1), pick(1, 2, 1)])).toEqual(scores([pick(0, 1), pick(0, 1), pick(1, 0, 1), pick(1, 2, 1)]));
  });
  const equal = (a: number, b: number): SolverPick => ({ ...pick(a, b), equal: true });
  it("brings two decks within 20 points, whichever way round they are", () => {
    expect(scores([pick(0, 1), equal(0, 2)])).toEqual([100, 0, 80, 0]);
    expect(scores([pick(0, 1), equal(2, 0)])).toEqual([100, 0, 80, 0]);
    expect(scores([equal(0, 1)])).toEqual([0, 0, 0, 0]);
  });
  it("keeps a higher deck higher when the two are also equal, without a conflict", () => {
    const s = solve(decks, 5, 2, [pick(0, 1), equal(0, 1)]);
    expect(s.conflict).toBe(false);
    expect(scores([pick(0, 1), equal(0, 1)]).slice(0, 2)).toEqual([100, 80]);
  });
  it("doesn't lift one of several tied top decks above the others to bring the rest closer", () => {
    const many = Array.from({ length: 8 }, (_, c) => deck(c));
    const s = solve(many, 8, 1, [pick(0, 4), pick(1, 5), pick(4, 6), pick(5, 7), equal(2, 4), equal(3, 5), equal(2, 6)]);
    const at = (d: number) => scaled(s.raw[0]![d]!, s.top[0]!);
    expect([s.conflict, Math.round(100 * at(0)), Math.round(100 * at(1))]).toEqual([false, 100, 100]);
    expect(Math.abs(at(2) - at(6))).toBeLessThan(0.21);
  });
  it("puts one trait above another for the same deck", () => {
    const cross: SolverPick = { weight: 1, hi: { trait: 1, deck: 1 }, lo: { trait: 0, deck: 1 } };
    const picks = [pick(0, 1), pick(1, 2), pick(3, 1, 1, 1), cross];
    expect(scores(picks, 1)[1]!).toBeGreaterThan(scores(picks, 0)[1]!);
  });
});
