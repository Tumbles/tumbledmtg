import { describe, expect, it } from "vitest";
import { eloWeights, pickWeightedIndex } from "./bot-ratings";

describe("TumbleBot's deck pick", () => {
  it("favors a higher rating by Elo odds: 400 points is 10 to 1", () => {
    const hits = [0, 0, 0];
    const n = 4000;
    const weights = eloWeights([800, 1200, 1600]); // 1, 10, 100
    for (let i = 0; i < n; i++) hits[pickWeightedIndex(weights, (i + 0.5) / n)]!++;
    expect(hits.map((h) => Math.round((h / n) * 1000))).toEqual([9, 90, 901]);
    const [a, b] = eloWeights([1600, 1200]);
    expect(Math.round((a! / (a! + b!)) * 100)).toBe(91);
  });
});
