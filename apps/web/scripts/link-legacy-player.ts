/**
 * Usage: pnpm legacy:link <legacy player id> <username>
 * Links a player of the old Challonge tournaments to an account (for a participant that matched no old account, or
 * matched the wrong one): their old matches and tournament places move to the account and ratings are rebuilt.
 * Without arguments, lists the legacy players that have no account.
 */
import { eq, isNull } from "drizzle-orm";
import { getDb } from "../src/db";
import { legacyPlayer, user } from "../src/db/schema";
import { linkLegacyPlayer } from "../src/lib/legacy-matches";

const db = getDb();
const [id, username] = process.argv.slice(2);
if (!id || !username) {
  for (const p of await db.select().from(legacyPlayer).where(isNull(legacyPlayer.userId))) console.log(`${p.id}\t${p.name}`);
  process.exit(0);
}
const [u] = await db.select({ id: user.id }).from(user).where(eq(user.username, username.toLowerCase()));
if (!u) throw new Error(`No account with the username ${username}.`);
await linkLegacyPlayer(db, id, u.id);
console.log(`Linked ${id} to ${username}.`);
process.exit(0);
