import { boolean, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, unique } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { deck, deckVersion } from "./decks";
import { legacyUser } from "./legacy";

/** A weekly tournament: each week's tournament is created from it 7 days before its start. */
export const tournamentTemplate = pgTable("tournament_template", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  format: text("format").notNull(),
  /** 0 = Sunday … 6 = Saturday, in TOURNAMENT_TZ (lib/tournament-config.ts). */
  weekday: integer("weekday").notNull(),
  /** "HH:MM" in TOURNAMENT_TZ. */
  time: text("time").notNull(),
  active: boolean("active").notNull().default(true),
  /** TumbleBot settings (lib/tournament-config.ts): at least this many TumbleBots… */
  botMin: integer("bot_min").notNull().default(0),
  /** …and enough to make the number of players none (no rule), even, a multiple of four or a power of 2. */
  botFill: text("bot_fill").notNull().default("none"),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A tournament. kind: weekly (from a template), planned (by an organiser) or legacy (the old site's Challonge
 * tournaments, read-only). status: upcoming → waiting (past the start, missing players) → running → finished,
 * or cancelled.
 */
export const tournament = pgTable(
  "tournament",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    format: text("format").notNull(),
    /** single_elim, double_elim or swiss; a weekly tournament that starts with exactly 3 players becomes round_robin. legacy for old ones. */
    structure: text("structure").notNull(),
    /** random or rating. */
    seeding: text("seeding").notNull().default("random"),
    /** Swiss only: 0, 4 or 8. */
    topCut: integer("top_cut").notNull().default(0),
    /** Swiss rounds set by the organiser; null = by the number of players. */
    swissRounds: integer("swiss_rounds"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("upcoming"),
    cancelReason: text("cancel_reason"),
    botMin: integer("bot_min").notNull().default(0),
    botFill: text("bot_fill").notNull().default("none"),
    templateId: text("template_id").references(() => tournamentTemplate.id, { onDelete: "set null" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    /** Old tournaments: where they were on Challonge. */
    legacy: jsonb("legacy").$type<{ challongeId: number; challongeUrl: string; type: string }>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("tournament_status").on(t.status, t.startsAt), unique("tournament_template_start").on(t.templateId, t.startsAt)],
);

/** A registered player: deck version, check-in, start vote, drop, and the final place and stars. */
export const tournamentPlayer = pgTable(
  "tournament_player",
  {
    id: serial("id").primaryKey(),
    tournamentId: text("tournament_id").notNull().references(() => tournament.id, { onDelete: "cascade" }),
    /** Null for an old tournament's participant without an account (and once an account is deleted). */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    /** Display name when registered; an old tournament's participant name. */
    name: text("name").notNull(),
    /** Old tournaments: the imported account the participant was matched to. */
    legacyUserId: text("legacy_user_id").references(() => legacyUser.id),
    deckId: text("deck_id").references(() => deck.id),
    deckVersionId: integer("deck_version_id").references(() => deckVersion.id),
    /** A TumbleBot entrant, added when the tournament starts (no user; its deck comes from TumbleBot's choice list). */
    bot: boolean("bot").notNull().default(false),
    registeredAt: timestamp("registered_at", { withTimezone: true }).notNull().defaultNow(),
    checkedInAt: timestamp("checked_in_at", { withTimezone: true }),
    votedAt: timestamp("voted_at", { withTimezone: true }),
    /** Removed: missing at the start, or by an organiser. No longer in the tournament. */
    removedAt: timestamp("removed_at", { withTimezone: true }),
    /** Swiss: dropped between rounds (or after losing a match without ever connecting). */
    droppedAt: timestamp("dropped_at", { withTimezone: true }),
    seed: integer("seed"),
    /** Final place range: 5 and 8 for players who share 5th to 8th. */
    placeLow: integer("place_low"),
    placeHigh: integer("place_high"),
    stars: integer("stars"),
    /** Stars set by an organiser, used instead of the computed ones. */
    starsOverride: integer("stars_override"),
  },
  (t) => [unique("tournament_player_user").on(t.tournamentId, t.userId), index("tournament_player_by_user").on(t.userId)],
);

/** A round: its stage and byes. Its matches are `match` rows with this tournament and round. */
export const tournamentRound = pgTable(
  "tournament_round",
  {
    tournamentId: text("tournament_id").notNull().references(() => tournament.id, { onDelete: "cascade" }),
    roundNo: integer("round_no").notNull(),
    /** bracket (single elimination), swiss, cut (the top cut after Swiss) or round_robin. */
    stage: text("stage").notNull(),
    /** Players with a bye this round, at their table. */
    byes: jsonb("byes").$type<{ table: number; userId: string }[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tournamentId, t.roundNo] })],
);
