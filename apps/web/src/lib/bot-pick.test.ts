import { describe, expect, it } from "vitest";
import { pickWeightedIndex } from "./bot-ratings";

describe("TumbleBot's deck pick", () => {
  it("lands on each deck in proportion to its rating", () => {
    const ratings = [800, 1200, 2000]; // shares 0.2, 0.3, 0.5
    const hits = [0, 0, 0];
    const n = 4000;
    for (let i = 0; i < n; i++) hits[pickWeightedIndex(ratings, (i + 0.5) / n)]!++;
    expect(hits.map((h) => h / n)).toEqual([0.2, 0.3, 0.5]);
  });
});
