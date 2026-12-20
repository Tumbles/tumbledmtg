import { describe, expect, it } from "vitest";
import { botsNeeded } from "./tournament-config";

describe("botsNeeded", () => {
  it("adds none by default and at least the minimum", () => {
    expect(botsNeeded(5, 0, "none")).toBe(0);
    expect(botsNeeded(5, 2, "none")).toBe(2);
  });
  it("rounds the field up to even, a multiple of four or a power of 2", () => {
    expect(botsNeeded(5, 0, "even")).toBe(1);
    expect(botsNeeded(5, 0, "mult4")).toBe(3);
    expect(botsNeeded(5, 0, "pow2")).toBe(3);
    expect(botsNeeded(9, 0, "pow2")).toBe(7);
    expect(botsNeeded(8, 0, "pow2")).toBe(0);
    expect(botsNeeded(5, 4, "mult4")).toBe(7);
  });
});
