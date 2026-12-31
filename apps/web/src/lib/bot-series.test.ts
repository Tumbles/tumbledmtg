import { describe, expect, it } from "vitest";
import { seriesOf } from "./bot-series";

describe("best-of-three matches inside the repeating TumbleBot match", () => {
  it("decides a match at two wins, and starts the next one", () => {
    const s = seriesOf([1, 2, 2, 1, 1, 2], 3);
    expect(s.decided).toEqual([null, null, 2, null, 1, null]);
    expect(s.position).toEqual([1, 2, 3, 1, 2, 1]);
    expect(s.done).toBe(2);
    expect(s.open).toEqual({ games: 1, wins: [0, 1] });
  });
  it("goes on after draws until a seat leads", () => {
    expect(seriesOf([null, null, null, 1], 3).decided).toEqual([null, null, null, 1]);
    expect(seriesOf([1, null, null], 3).decided).toEqual([null, null, 1]);
  });
});
