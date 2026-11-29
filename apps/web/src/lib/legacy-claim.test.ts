import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeTestDb, resetTestDb } from "@/test/db";

describe.skipIf(!process.env.TEST_DATABASE_URL)("claimLegacyUser (needs TEST_DATABASE_URL)", () => {
  let db: Awaited<ReturnType<typeof resetTestDb>>;
  let s: typeof import("@/db/schema");
  let claimLegacyUser: typeof import("./legacy-claim").claimLegacyUser;

  const addUser = (id: string, username: string | null) =>
    db.insert(s.user).values({ id, name: id, email: `${id}@x.test`, username });

  beforeAll(async () => {
    db = await resetTestDb();
    s = await import("@/db/schema");
    ({ claimLegacyUser } = await import("./legacy-claim"));
    await db.insert(s.legacyUser).values([
      { id: "fs1", discordId: "111", username: "OldName" },
      { id: "fs2", discordId: "222", username: "Taken" },
      { id: "fs3", discordId: "333", username: "Decks" },
    ]);
  });
  afterAll(closeTestDb);

  it("claims by Discord ID and pre-fills the username", async () => {
    await addUser("u1", null);
    await claimLegacyUser("u1", "111");
    const [u] = await db.select().from(s.user).where(eq(s.user.id, "u1"));
    expect(u).toMatchObject({ username: "oldname", displayUsername: "OldName" });
    const [l] = await db.select().from(s.legacyUser).where(eq(s.legacyUser.id, "fs1"));
    expect(l?.claimedBy).toBe("u1");
  });

  it("gives the old decklists to the new account", async () => {
    await db.insert(s.deck).values([
      { id: "old1", ownerId: null, legacyOwnerId: "fs3", name: "Old list", format: "standard", visibility: "public", legacyId: "old1" },
      { id: "other", ownerId: null, legacyOwnerId: "fs2", name: "Someone else's", format: "standard", visibility: "public" },
    ]);
    await addUser("u6", null);
    await claimLegacyUser("u6", "333");
    const decks = await db.select({ id: s.deck.id, ownerId: s.deck.ownerId }).from(s.deck);
    expect(decks.find((d) => d.id === "old1")?.ownerId).toBe("u6");
    expect(decks.find((d) => d.id === "other")?.ownerId).toBeNull();
  });

  it("a second account cannot claim the same legacy user", async () => {
    await addUser("u2", null);
    await claimLegacyUser("u2", "111");
    const [u] = await db.select().from(s.user).where(eq(s.user.id, "u2"));
    expect(u?.username).toBeNull();
  });

  it("keeps the claim when the old username is taken", async () => {
    await addUser("u3", null);
    await addUser("u4", "taken");
    await claimLegacyUser("u3", "222");
    const [l] = await db.select().from(s.legacyUser).where(eq(s.legacyUser.id, "fs2"));
    expect(l?.claimedBy).toBe("u3");
    const [u] = await db.select().from(s.user).where(eq(s.user.id, "u3"));
    expect(u?.username).toBeNull();
  });

  it("ignores Discord IDs that were never imported", async () => {
    await addUser("u5", null);
    await expect(claimLegacyUser("u5", "999")).resolves.toBeUndefined();
  });
});
