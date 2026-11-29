import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { deck, legacyUser, user } from "@/db/schema";
import { linkLegacyUser } from "./legacy-matches";

/** Ties an imported old-site account to the new account that has just linked the same Discord ID. */
export async function claimLegacyUser(userId: string, discordId: string): Promise<void> {
  const db = getDb();
  const claimed = await db
    .update(legacyUser)
    .set({ claimedBy: userId, claimedAt: new Date() })
    .where(and(eq(legacyUser.discordId, discordId), isNull(legacyUser.claimedBy)))
    .returning();
  const legacy = claimed[0];
  if (!legacy) return;
  // The old decklists become theirs
  await db.update(deck).set({ ownerId: userId }).where(and(eq(deck.legacyOwnerId, legacy.id), isNull(deck.ownerId)));
  // So do their old tournament matches and ratings
  await linkLegacyUser(db, legacy.id, userId);
  // Pre-fill the username when the account has none yet and the old one is free.
  try {
    await db
      .update(user)
      .set({ username: legacy.username.toLowerCase(), displayUsername: legacy.username })
      .where(and(eq(user.id, userId), isNull(user.username)));
  } catch {
    // Name already taken: the user picks one on the onboarding page.
  }
}
