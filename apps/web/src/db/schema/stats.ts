import { boolean, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp } from "drizzle-orm/pg-core";

/**
 * A deck as it was in one game, held here so editing or deleting decks later changes nothing. `main` and `sideboard`
 * are the cards as played (after sideboarding); null when they aren't known.
 */
export interface PlayedDeck {
  deckId: string;
  versionId: number;
  versionNo: number;
  name: string;
  main: { name: string; count: number; art?: number }[] | null;
  sideboard: { name: string; count: number; art?: number }[] | null;
}

/**
 * One row per finished game: the facts the player one / player two statistics are made from (lib/stats.ts). Kept
 * apart from `match` so later changes to matches, decks or accounts don't change what was recorded.
 */
export const gameStat = pgTable(
  "game_stat",
  {
    matchId: text("match_id").notNull(),
    gameNo: integer("game_no").notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }).notNull().defaultNow(),
    format: text("format").notNull(),
    bestOf: integer("best_of").notNull(),
    /** As `match.source`, `match.queue` and `match.rated`. */
    source: text("source").notNull(),
    queue: text("queue"),
    rated: boolean("rated").notNull(),
    seat1Ai: boolean("seat1_ai").notNull(),
    seat2Ai: boolean("seat2_ai").notNull(),
    /** The seat that was Player One (went first); null when the game ended before that was decided. */
    firstSeat: integer("first_seat"),
    /** Null for a draw. */
    winnerSeat: integer("winner_seat"),
    /** game_loss, concede, timeout, disconnect or draw. */
    reason: text("reason").notNull(),
    /** Fingerprint of what the Player One and Player Two emblems did in this game. */
    emblems: text("emblems"),
    /** A person had the TumbleBot button playing for them at some point in the game. */
    seat1Bot: boolean("seat1_bot").notNull().default(false),
    seat2Bot: boolean("seat2_bot").notNull().default(false),
    seat1Deck: jsonb("seat1_deck").$type<PlayedDeck>(),
    seat2Deck: jsonb("seat2_deck").$type<PlayedDeck>(),
    /** A test account played: left out of the statistics. */
    excluded: boolean("excluded").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.matchId, t.gameNo] }), index("game_stat_ended").on(t.endedAt)],
);

/** A stretch of games played under the same major rules. A game belongs to the latest one started before it ended. */
export const statsRulesPeriod = pgTable("stats_rules_period", {
  id: serial("id").primaryKey(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  label: text("label").notNull(),
  emblems: text("emblems"),
});

/** The Google spreadsheet's progress (one row). */
export const statsSheet = pgTable("stats_sheet", {
  id: integer("id").primaryKey(),
  firstSentAt: timestamp("first_sent_at", { withTimezone: true }).notNull(),
  lastSentAt: timestamp("last_sent_at", { withTimezone: true }).notNull(),
  /** What the last sending held, to see whether there is anything new. */
  signature: text("signature").notNull(),
});
