import { describe, expect, it, vi } from "vitest";

// A guest's browser: a guest cookie and no session
vi.mock("./session", () => ({ currentUser: async () => null, currentPlayerId: async () => "guest_x" }));
vi.mock("@/db", () => ({ getDb: () => ({}), schema: {} }));

describe("a guest is not signed in", () => {
  const post = (body: unknown) => new Request("http://x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  it("is refused a queue, a custom game, a tournament and saving a deck", async () => {
    const queue = await import("@/app/api/play/queue/route");
    const games = await import("@/app/api/play/games/route");
    const tournament = await import("@/app/api/tournaments/[id]/route");
    const decks = await import("@/app/api/decks/route");
    const params = { params: Promise.resolve({ id: "t" }) };
    for (const res of [
      await queue.POST(post({ queue: "ranked", deckId: "d" })),
      await games.POST(post({ deckId: "d" })),
      await tournament.POST(post({ action: "register", deckId: "d" }), params),
      await decks.POST(post({ name: "n" })),
    ]) expect(res.status).toBe(401);
  });
});
