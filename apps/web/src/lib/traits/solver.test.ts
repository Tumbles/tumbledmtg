import { describe, expect, it } from "vitest";
import { chooseQuestion, questionKey } from "./chooser";
import { scaled, solve, solvePressed, type SolverDeck, type SolverPick } from "./solver";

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
  it("keeps the sum of the traits up for every deck, also with a trait that has no comparisons", () => {
    const picks = [pick(0, 1), pick(1, 2)];
    const s = solve(decks, 5, 2, picks, { floor: { decks: [0, 1, 2, 3], traits: [0, 1], least: 0.22 } });
    const at = decks.map((_, d) => scaled(s.raw[0]![d]!, s.top[0]!));
    const other = decks.map((_, d) => scaled(s.raw[1]![d]!, s.top[1]!));
    decks.forEach((_, d) => expect(at[d]! + other[d]!).toBeGreaterThan(0.215));
    expect(other[2]!).toBeGreaterThan(0.05);
    expect(at[0]!).toBeGreaterThan(at[1]!);
    expect(at[1]!).toBeGreaterThan(at[2]!);
    expect(s.conflict).toBe(false);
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
  it("brings two decks within 5 points, whichever way round they are", () => {
    expect(scores([pick(0, 1), equal(0, 2)])).toEqual([100, 0, 95, 0]);
    expect(scores([pick(0, 1), equal(2, 0)])).toEqual([100, 0, 95, 0]);
    expect(scores([equal(0, 1)])).toEqual([0, 0, 0, 0]);
  });
  it("keeps a higher deck higher when the two are also equal, without a conflict", () => {
    const s = solve(decks, 5, 2, [pick(0, 1), equal(0, 1)]);
    expect(s.conflict).toBe(false);
    expect(scores([pick(0, 1), equal(0, 1)]).slice(0, 2)).toEqual([100, 95]);
  });
  it("doesn't lift one of several tied top decks above the others to bring the rest closer", () => {
    const many = Array.from({ length: 8 }, (_, c) => deck(c));
    const s = solve(many, 8, 1, [pick(0, 4), pick(1, 5), pick(4, 6), pick(5, 7), equal(2, 4), equal(3, 5), equal(2, 6)]);
    const at = (d: number) => scaled(s.raw[0]![d]!, s.top[0]!);
    expect([s.conflict, Math.round(100 * at(0)), Math.round(100 * at(1))]).toEqual([false, 100, 100]);
    expect(Math.abs(at(2) - at(6))).toBeLessThan(0.055);
  });
  it("leans a second trait onto other cards when the comparisons allow it", () => {
    // Trait 0 needs card 1. Trait 1 could use card 1 or 2, which only ever appear together there.
    const both = [deck(0, 1), deck(0, 1, 2), deck(0)];
    const picks = [pick(0, 2), pick(1, 2, 1, 1)];
    const plain = solve(both, 3, 2, picks).weights[1]!;
    const s = solvePressed(both, 3, 2, picks, [0, 1], [4, 4, 4]);
    expect(plain[1]).toBeCloseTo(plain[2]!, 2);
    expect(s.weights[0]![1]!).toBeGreaterThan(0.9);
    expect(s.weights[1]![1]!).toBeLessThan(0.95 * s.weights[1]![2]!);
  });
  it("asks only about the locked decks", async () => {
    const picks = [pick(0, 1), pick(1, 2)];
    const solution = solve(decks, 5, 2, picks);
    const skip = new Set<string>();
    for (let i = 0; i < 4; i++) {
      const q = await chooseQuestion({ decks, cardCount: 5, traitCount: 2, pool: [0, 1, 2, 3], legal: decks.map(() => true), starred: decks.map(() => false), crossTraits: [0, 1], picks, solution, skip, locked: [2, 3] });
      expect(q!.a.deck > 1 || q!.b.deck > 1).toBe(true);
      skip.add([q!.a, q!.b].map((x) => `${x.trait}:${x.deck}`).sort().join("|"));
    }
  });
  it("isn't asked about copies of two decks that were just compared", async () => {
    // Decks 0 to 2 are nearly the same, and so are 3 to 5; 6 and 7 are something else.
    const many = [deck(0, 1, 2, 3), deck(0, 1, 2, 3, 8), deck(0, 1, 2, 3, 9), deck(4, 5, 6, 7), deck(4, 5, 6, 7, 10), deck(4, 5, 6, 7, 11), deck(12, 13, 14, 15), deck(16, 17, 18, 19)];
    const picks = [pick(0, 3)];
    const q = await chooseQuestion({ decks: many, cardCount: 20, traitCount: 1, pool: many.map((_, i) => i), legal: many.map(() => true), starred: many.map(() => false), crossTraits: [], picks, solution: solve(many, 20, 1, picks), skip: new Set(["0:0|0:3"]) });
    expect(Math.max(q!.a.deck, q!.b.deck)).toBeGreaterThan(5);
  });
  it("moves a deck that keeps winning on to higher ones", async () => {
    // Deck 5 beat the three lowest; 0 to 2 are above it in turn.
    const row = Array.from({ length: 9 }, (_, i) => deck(2 * i, 2 * i + 1));
    const picks = [pick(0, 1), pick(1, 2), pick(2, 3), pick(3, 4), pick(5, 6), pick(5, 7), pick(5, 8), pick(4, 6), pick(4, 7)];
    const q = await chooseQuestion({ decks: row, cardCount: 18, traitCount: 1, pool: row.map((_, i) => i), legal: row.map(() => true), starred: row.map(() => false), crossTraits: [], picks, solution: solve(row, 18, 1, picks), skip: new Set(["0:5|0:6", "0:5|0:7", "0:5|0:8"]), only: 0, locked: [5] });
    expect([q!.a.deck, q!.b.deck].find((x) => x !== 5)!).toBeLessThan(5);
  });
  it("asks a locked deck about the one that would move it, not about decks at 0", async () => {
    // Decks 1 and 2 are level: both lost to 0, and each beat one. The other 40 were never compared.
    const row = Array.from({ length: 45 }, (_, i) => deck(i));
    const picks = [pick(0, 1), pick(0, 2), pick(1, 3), pick(2, 4)];
    const q = await chooseQuestion({ decks: row, cardCount: 45, traitCount: 1, pool: row.map((_, i) => i), legal: row.map(() => true), starred: row.map(() => false), crossTraits: [], picks, solution: solve(row, 45, 1, picks), skip: new Set(["0:0|0:1", "0:1|0:3"]), only: 0, locked: [1] });
    expect([q!.a.deck, q!.b.deck].sort()).toEqual([1, 2]);
  });
  it("doesn't ask a locked deck what its earlier answers already tell", async () => {
    // 0 to 8 are in order. Deck 9 lost to 2, 3 and 4 and beat 6, 7 and 8, so only 5 is open; 0 and 1 are well above it.
    const row = Array.from({ length: 10 }, (_, i) => deck(2 * i, 2 * i + 1));
    const picks = [...Array.from({ length: 8 }, (_, i) => pick(i, i + 1)), ...[2, 3, 4].map((i) => pick(i, 9)), ...[6, 7, 8].map((i) => pick(9, i))];
    const asked = picks.map((p) => questionKey({ a: p.hi, b: p.lo }));
    const q = await chooseQuestion({ decks: row, cardCount: 20, traitCount: 1, pool: row.map((_, i) => i), legal: row.map(() => true), starred: row.map(() => false), crossTraits: [], picks, solution: solve(row, 20, 1, picks), skip: new Set(asked), only: 0, locked: [9] });
    expect([q!.a.deck, q!.b.deck].sort()).toEqual([5, 9]);
  });
  it("still asks about a locked deck that nothing is likely to move", async () => {
    // Deck 1 beat 2 and lost to 0; 3 plays the same cards as 2 and hasn't been asked about.
    const row = [deck(0), deck(1), deck(2), deck(2)];
    const picks = [...Array.from({ length: 8 }, () => pick(1, 2)), pick(0, 1)];
    const q = await chooseQuestion({ decks: row, cardCount: 3, traitCount: 1, pool: [0, 1, 2, 3], legal: row.map(() => true), starred: row.map(() => false), crossTraits: [], picks, solution: solve(row, 3, 1, picks), skip: new Set(["0:0|0:1", "0:1|0:2"]), only: 0, locked: [1] });
    expect([q!.a.deck, q!.b.deck].sort()).toEqual([1, 3]);
  });
  it("puts one trait above another for the same deck", () => {
    const cross: SolverPick = { weight: 1, hi: { trait: 1, deck: 1 }, lo: { trait: 0, deck: 1 } };
    const picks = [pick(0, 1), pick(1, 2), pick(3, 1, 1, 1), cross];
    expect(scores(picks, 1)[1]!).toBeGreaterThan(scores(picks, 0)[1]!);
  });
});
