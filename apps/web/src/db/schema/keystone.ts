import { integer, pgTable, text } from "drizzle-orm/pg-core";

/**
 * Admins' "Keystone Cards", in tiers. Only the cards above tier 1 are stored; every other card of the pool (basic lands apart) is in tier 1.
 * Highest tier first, then `position` (0 first) gives the order. See lib/deck-art.ts for how a deck's keystone card is chosen.
 */
export const keystoneCard = pgTable("keystone_card", {
  name: text("name").primaryKey(),
  /** The default 2 is for the rows the first version of the list had: they beat every unlisted card, so they start in tier 2. */
  tier: integer("tier").notNull().default(2),
  position: integer("position").notNull(),
});
