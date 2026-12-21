import { integer, pgTable, text } from "drizzle-orm/pg-core";

/** The Deck of the Day that was actually shown on each Vancouver day (days since 1970). The no-repeat rule reads it. */
export const dailyDeck = pgTable("daily_deck", {
  day: integer("day").primaryKey(),
  deckId: text("deck_id").notNull(),
});
