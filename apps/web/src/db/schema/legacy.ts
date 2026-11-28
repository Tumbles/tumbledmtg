import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth";

/**
 * Users imported from the old site's Firestore. A first Discord sign-in (or a later
 * Discord link) whose Discord ID matches claims the row, which ties the old decklists
 * and tournament history to the new account.
 */
export const legacyUser = pgTable("legacy_user", {
  /** Firestore document ID. */
  id: text("id").primaryKey(),
  discordId: text("discord_id").notNull().unique(),
  username: text("username").notNull(),
  joinedAt: timestamp("joined_at", { withTimezone: true }),
  /** The old profile document, kept as is. */
  data: jsonb("data"),
  claimedBy: text("claimed_by").unique().references(() => user.id),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
});
