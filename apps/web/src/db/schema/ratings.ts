import { doublePrecision, index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { user } from "./auth";
import { deck, deckVersion } from "./decks";
import { legacyUser } from "./legacy";

/**
 * A player of the old site's Challonge tournaments (docs/spec-leagues.md, "Old tournaments"): matched to an imported
 * old account when possible, else only a name. `userId` is set once an account is linked; the player's matches then
 * belong to that account.
 */
export const legacyPlayer = pgTable("legacy_player", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  legacyUserId: text("legacy_user_id").references(() => legacyUser.id),
  userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A player's Glicko-2 rating in a format, rebuilt from the rated matches (lib/ratings.ts). `playerKey` is `u:<user id>`
 * or `l:<legacy player id>`. The values are as of `lastRatedAt`; uncertainty grows from there (lib/glicko.ts).
 */
export const rating = pgTable(
  "rating",
  {
    playerKey: text("player_key").notNull(),
    format: text("format").notNull(),
    /** Null for a legacy player without an account: not on the ladder. */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    rating: doublePrecision("rating").notNull(),
    rd: doublePrecision("rd").notNull(),
    volatility: doublePrecision("volatility").notNull(),
    lastRatedAt: timestamp("last_rated_at", { withTimezone: true }).notNull(),
    wins: integer("wins").notNull().default(0),
    losses: integer("losses").notNull().default(0),
    draws: integer("draws").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.playerKey, t.format] }), index("rating_ladder").on(t.format, t.lastRatedAt)],
);

/**
 * A league run: one deck version and up to 5 best-of-3 matches (docs/spec-leagues.md). status: active, or ended
 * (endReason complete, month_end or retired). A run that ended with no matches is deleted instead.
 */
export const leagueRun = pgTable(
  "league_run",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    /** The league: "yyyy-mm" in LEAGUE_TZ when the run started. */
    month: text("month").notNull(),
    format: text("format").notNull(),
    deckId: text("deck_id").notNull().references(() => deck.id),
    deckVersionId: integer("deck_version_id").notNull().references(() => deckVersion.id),
    status: text("status").notNull(),
    endReason: text("end_reason"),
    /** Matches with a result. */
    wins: integer("wins").notNull().default(0),
    losses: integer("losses").notNull().default(0),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("league_run_active").on(t.userId).where(sql`${t.status} = 'active'`),
    index("league_run_month").on(t.month, t.status),
    index("league_run_version").on(t.deckVersionId),
  ],
);

/**
 * A deck TumbleBot has piloted, rated as if it were a player of its own (lib/bot-ratings.ts): Glicko-2 from TumbleBot against
 * TumbleBot games. Kept when the deck leaves TumbleBot's choice list.
 */
export const botDeckRating = pgTable(
  "bot_deck_rating",
  {
    deckId: text("deck_id").primaryKey().references(() => deck.id, { onDelete: "cascade" }),
    rating: doublePrecision("rating").notNull(),
    rd: doublePrecision("rd").notNull(),
    volatility: doublePrecision("volatility").notNull(),
    lastRatedAt: timestamp("last_rated_at", { withTimezone: true }).notNull(),
    wins: integer("wins").notNull().default(0),
    losses: integer("losses").notNull().default(0),
    draws: integer("draws").notNull().default(0),
  },
);
