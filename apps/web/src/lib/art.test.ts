import { describe, expect, it, vi } from "vitest";

const pool: Record<string, { name: string; picture: string | null }> = {
  angel: { name: "Angel", picture: "cur-angel" },
  "new name": { name: "New Name", picture: "cur-renamed" },
};
vi.mock("./cards", () => ({ findCard: (n: string) => pool[n.toLowerCase()] }));
const { keystonePicture } = await import("./art");

describe("keystonePicture", () => {
  it("uses the card's current picture, not the version saved in the deck", () => {
    expect(keystonePicture("Angel", { picture: "saved-angel" })).toBe("cur-angel");
  });
  it("follows a rename through the card's newest version", () => {
    expect(keystonePicture("Old Name", { picture: "saved-old", latest: { name: "New Name" } })).toBe("cur-renamed");
  });
  it("uses the saved version only when the card has left the pool", () => {
    expect(keystonePicture("Gone Card", { picture: "saved-gone", latest: { name: "Gone Card" } })).toBe("saved-gone");
    expect(keystonePicture("Gone Card")).toBeNull();
  });
});
