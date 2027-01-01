import { describe, expect, it } from "vitest";
import { cardTrait, deckTraits, TRAITS } from "./list";
import { buildModel, currentGroups, groupVersions, scoringCard, toResult, versionQuestion, type TraitData, type VersionInfo } from "./model";
import type { Solution } from "./solver";

const v = (card: number, no: number, cls: number) => ({ card, no, cls }) as VersionInfo;
// Card 1 has versions 10, 11 (wording of 10 only), 12 and 13; card 2 has version 20.
const versions = { 10: v(1, 1, 10), 11: v(1, 2, 10), 12: v(1, 3, 12), 13: v(1, 4, 13), 20: v(2, 1, 20) };
const data = (links: TraitData["links"], decks: number[][]): TraitData => ({
  versions, latest: {}, gone: [], links, excluded: [],
  decks: decks.map((c, i) => ({ version: i, id: "", name: "", by: "", pool: true, legal: true, stars: 0, size: 60, cards: c.map((x) => [x, 4]), side: [] })),
  picks: decks.length > 1 ? [{ id: 1, weight: 1, equal: false, hi: { trait: "combo", deck: 0 }, lo: { trait: "combo", deck: 1 } }] : [],
});

describe("card versions in trait scores", () => {
  it("count as one card until answered to be different", () => {
    const g = groupVersions(versions, []);
    expect(new Set([10, 11, 12, 13].map((x) => g.get(x))).size).toBe(1);
    expect(g.get(20)).not.toBe(g.get(10));
    const h = groupVersions(versions, [{ a: 11, b: 12, same: false }]);
    expect(h.get(10)).toBe(h.get(11));
    expect(h.get(12)).not.toBe(h.get(10));
    expect(h.get(13)).toBe(h.get(12));
  });
  it("are asked about against the current version, unless the card has left the pool", () => {
    const d = { ...data([], [[10], [20]]), latest: { 1: 12, 2: 20 } };
    expect(versionQuestion(d)).toEqual({ a: 10, b: 12 });
    expect(versionQuestion({ ...d, links: [{ a: 10, b: 12, same: false }] })).toBeNull();
    expect(versionQuestion({ ...d, gone: [1] })).toBeNull();
    expect(versionQuestion(d, () => false)).toBeNull();
    expect(versionQuestion(d, (v) => v === 10)).toEqual({ a: 10, b: 12 });
  });
  it("are asked about once both were in compared decks, but not for wording or known answers", () => {
    expect(versionQuestion(data([], [[10], [11]]))).toBeNull();
    expect(versionQuestion(data([], [[11], [12], [13]]))).toEqual({ a: 11, b: 12 });
    expect(versionQuestion(data([{ a: 10, b: 12, same: false }], [[11], [12]]))).toBeNull();
    expect(versionQuestion(data([{ a: 10, b: 13, same: true }, { a: 13, b: 12, same: false }], [[10], [12]]))).toBeNull();
  });
});

describe("an excluded deck", () => {
  it("is left out of questions, comparisons and version questions, and comes back when included", () => {
    const d = data([], [[11], [12], [20]]);
    expect(buildModel(d)).toMatchObject({ pool: [0, 1, 2], picks: [{}] });
    const out = { ...d, excluded: [1] };
    expect(buildModel(out)).toMatchObject({ pool: [0, 2], picks: [] });
    expect(versionQuestion(out)).toBeNull();
  });
});

describe("old cards", () => {
  const latest = { 1: 12, 2: 20 };
  const current = (links: Parameters<typeof data>[0], gone: number[]) => {
    const g = groupVersions(data(links, []).versions, links);
    const now = currentGroups({ latest, gone }, g);
    return Object.fromEntries([...g].map(([v, x]) => [v, now.has(x)]));
  };
  it("are versions answered to differ from the current one, and cards out of the pool", () => {
    expect(current([], [])).toMatchObject({ 10: true, 12: true, 20: true });
    expect(current([{ a: 10, b: 12, same: false }], [])).toMatchObject({ 10: false, 12: true });
    expect(current([], [1])).toMatchObject({ 10: false, 12: false, 20: true });
  });
});

describe("deck size", () => {
  it("averages a deck of over 60 cards, on the comparison page and in the Analysis popup", () => {
    const d = data([], [[10], [20]]);
    d.decks[1]!.size = 120;
    const m = buildModel(d);
    expect([m.decks[0]!.amounts[0], m.decks[1]!.amounts[0]]).toEqual([1, 0.5]);
    const scores = { combo: { top: 4, cards: { bolt: 1 } } };
    const at = (rest: number) => deckTraits(scores, [{ name: "Bolt", count: 4 }, { name: "Other", count: rest }])[0];
    expect([at(16), at(56), at(116)]).toEqual([1, 1, 0.5]);
  });
});

describe("scores for the rest of the site", () => {
  it("go by the version in the list when it counts as a different card than the current one", () => {
    const d = { ...data([{ a: 10, b: 13, same: false }, { a: 12, b: 13, same: true }], [[10], [13]]), latest: { 1: 13, 2: 20 } };
    const m = buildModel(d);
    const at = (x: number, y: number) => { const w = new Float64Array(m.cardCount); w[m.groups.get(10)!] = x; w[m.groups.get(13)!] = y; return w; };
    const r = toResult(d, m, { weights: TRAITS.map(() => at(0, 4)), top: TRAITS.map(() => 4) } as unknown as Solution);
    const scores = { combo: { ...r.combo!, cards: { bolt: r.combo!.cards[1]! } } };
    const of = (version?: number) => deckTraits(scores, [{ name: "Bolt", count: 4, version }])[0];
    expect([of(10), of(12), of(13), of()]).toEqual([0, 1, 1, 1]);
  });
});

describe("the sideboard", () => {
  it("counts with the main deck when cards are sorted", () => {
    const scores = { combo: { top: 4, cards: { bolt: 1 }, side: { bolt: 2, duress: 1 } } };
    expect(["Bolt", "Duress", "Island"].map((n) => cardTrait(scores, "combo", n))).toEqual([3, 1, 0]);
  });
  it("scores a card there as a different card, at a third, on top of the main deck's average", () => {
    const d = { ...data([{ a: 10, b: 13, same: false }], [[10], [20]]), latest: { 1: 13, 2: 20 } };
    d.decks[0]!.side = [[10, 2], [20, 1]];
    d.decks[0]!.size = 120;
    const m = buildModel(d);
    const main = scoringCard(m, 10, false);
    const side = scoringCard(m, 10, true);
    expect(main).not.toBe(side);
    const at = new Map([...m.decks[0]!.cards].map((c, i) => [c, m.decks[0]!.amounts[i]]));
    expect([at.get(main), at.get(side), at.get(scoringCard(m, 20, true)), at.get(scoringCard(m, 20, false))]).toEqual([0.5, 0.5 / 3, 0.25 / 3, undefined]);
    const w = new Float64Array(m.cardCount);
    w[main] = 4;
    w[side] = 8;
    const r = toResult(d, m, { weights: TRAITS.map(() => w), top: TRAITS.map(() => 10) } as unknown as Solution);
    // 2 (4 copies of 120) + a third of 4 (2 in the sideboard), of 10.
    expect(deckTraits(r, [{ name: "Bolt", count: 4, version: 10 }, { name: "Other", count: 116 }, { name: "Bolt", count: 2, version: 10, side: true }])[0]).toBeCloseTo(1 / 3);
  });
  it("counts for version questions", () => {
    const d = data([], [[20], [10]]);
    d.decks[0]!.side = [[12, 1]];
    expect(versionQuestion(d)).toEqual({ a: 10, b: 12 });
  });
});

describe("stars", () => {
  it("raise a comparison's weight by half for each star of the decks in it", () => {
    const d = data([], [[10], [20]]);
    d.decks[0]!.stars = 3;
    d.decks[1]!.stars = 1;
    d.picks.push({ id: 2, weight: 0.1, equal: true, hi: { trait: "combo", deck: 0 }, lo: { trait: "aggro", deck: 0 } });
    expect(buildModel(d).picks.map((p) => p.weight)).toEqual([3, 0.25]);
  });
});
