/**
 * Usage: pnpm legacy:precreate
 * Creates an account for every old-site player who has none yet: a Discord sign-in record for their Discord ID, the old
 * username, and a stand-in email (Discord gives us no email). The old decks, matches and ratings are attached with
 * the same claim a first Discord sign-in runs. When they sign in with Discord they land in this account. Safe to repeat.
 */
import { randomBytes } from "node:crypto";
import { isNull } from "drizzle-orm";
import { getDb } from "../src/db";
import { account, legacyUser, user } from "../src/db/schema";
import { claimLegacyUser } from "../src/lib/legacy-claim";

const db = getDb();
const id = () => randomBytes(16).toString("hex");
for (const l of await db.select().from(legacyUser).where(isNull(legacyUser.claimedBy))) {
  const userId = id();
  await db.insert(user).values({
    id: userId, name: l.username, email: `${l.discordId}@discord.tumbledmtg.invalid`, emailVerified: false,
    username: l.username.toLowerCase(), displayUsername: l.username,
  });
  await db.insert(account).values({ id: id(), accountId: l.discordId, providerId: "discord", userId, scope: "identify" });
  await claimLegacyUser(userId, l.discordId);
  console.log("created", l.username);
}
process.exit(0);
