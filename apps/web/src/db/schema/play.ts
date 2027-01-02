import { boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { deck, deckVersion } from "./decks";
import { leagueRun, legacyPlayer } from "./ratings";

/**
 * A match on the game server. status: starting (sent to the game server, waiting for both players)
 * → playing → finished; aborted when it never started, was cancelled or no game finished.
 */
export const match = pgTable(
  "match",
  {
    id: text("id").primaryKey(),
    format: text("format").notNull(),
    bestOf: integer("best_of").notNull(),
    /** Clock preset id (lib/play-config.ts). */
    clock: text("clock").notNull(),
    /** custom, queue, league or tournament. */
    source: text("source").notNull(),
    /** The queue that made it (lib/play-config.ts QUEUES), if any. */
    queue: text("queue"),
    rated: boolean("rated").notNull().default(false),
    status: text("status").notNull(),
    winnerSeat: integer("winner_seat"),
    /** Why the match ended: a game end reason, or abandoned, cancelled, server_error, organiser (result entered by an organiser). */
    endReason: text("end_reason"),
    /** Tournament matches: the tournament (lib/tournaments.ts), round and table. */
    tournamentId: text("tournament_id"),
    roundNo: integer("round_no"),
    tableNo: integer("table_no"),
    /** An old Challonge match (no decks, no game logs; may be a draw). */
    legacy: boolean("legacy").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("match_status").on(t.status, t.createdAt), index("match_tournament").on(t.tournamentId, t.roundNo)],
);

export const matchPlayer = pgTable(
  "match_player",
  {
    matchId: text("match_id").notNull().references(() => match.id, { onDelete: "cascade" }),
    seat: integer("seat").notNull(),
    /** Null once the account is deleted; `name` stays. */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    /** Display name when the match was made. */
    name: text("name").notNull(),
    /** Null for an old Challonge match. */
    deckId: text("deck_id").references(() => deck.id),
    deckVersionId: integer("deck_version_id").references(() => deckVersion.id),
    gamesWon: integer("games_won").notNull().default(0),
    /** win, loss or draw once the match is finished. */
    result: text("result"),
    /** League matches: the run played. */
    leagueRunId: text("league_run_id").references(() => leagueRun.id, { onDelete: "set null" }),
    /** Old Challonge matches of a player without an account. */
    legacyPlayerId: text("legacy_player_id").references(() => legacyPlayer.id),
    /** Rated matches: the shown rating (lib/glicko.ts) before and after, rewritten by every rating recompute. */
    shownBefore: integer("shown_before"),
    shownAfter: integer("shown_after"),
  },
  (t) => [primaryKey({ columns: [t.matchId, t.seat] }), index("match_player_user").on(t.userId)],
);

export const matchGame = pgTable(
  "match_game",
  {
    matchId: text("match_id").notNull().references(() => match.id, { onDelete: "cascade" }),
    gameNo: integer("game_no").notNull(),
    /** Null for a draw. */
    winnerSeat: integer("winner_seat"),
    /** game_loss, concede, timeout, disconnect or draw. */
    reason: text("reason").notNull(),
    log: jsonb("log").$type<string[]>().notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.matchId, t.gameNo] })],
);

/** A custom game waiting for an opponent, or a challenge to one player (`invitedId`). */
export const openGame = pgTable(
  "open_game",
  {
    id: text("id").primaryKey(),
    hostId: text("host_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    hostDeckId: text("host_deck_id").notNull().references(() => deck.id),
    hostDeckVersionId: integer("host_deck_version_id").notNull().references(() => deckVersion.id),
    format: text("format").notNull(),
    bestOf: integer("best_of").notNull(),
    clock: text("clock").notNull(),
    /** scrypt hash ("salt:hash"), or null for no password. */
    passwordHash: text("password_hash"),
    invitedId: text("invited_id").references(() => user.id, { onDelete: "cascade" }),
    /** open, started, cancelled or declined. */
    status: text("status").notNull().default("open"),
    matchId: text("match_id").references(() => match.id),
    /** A rematch pick: the match being played again (lib/play.ts rematchPick). */
    rematchOf: text("rematch_of"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("open_game_status").on(t.status, t.createdAt)],
);

/** A player waiting in a queue. One queue at a time. */
export const queueEntry = pgTable("queue_entry", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  queue: text("queue").notNull(),
  deckId: text("deck_id").notNull().references(() => deck.id),
  deckVersionId: integer("deck_version_id").notNull().references(() => deckVersion.id),
  /** League queue: the run waiting. */
  leagueRunId: text("league_run_id").references(() => leagueRun.id, { onDelete: "cascade" }),
  joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
});
