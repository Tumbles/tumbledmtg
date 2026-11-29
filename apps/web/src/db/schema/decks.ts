import { boolean, index, integer, jsonb, pgTable, serial, text, timestamp, unique } from "drizzle-orm/pg-core";
import type { StoredEntry } from "@tbld/rules";
import { user } from "./auth";
import { legacyUser } from "./legacy";

/** A deck. Its contents live in deck versions; `currentVersionId` is the latest. */
export const deck = pgTable(
  "deck",
  {
    id: text("id").primaryKey(),
    /** Null for an old-site decklist whose author hasn't signed in yet; `legacyOwnerId` names them. */
    ownerId: text("owner_id").references(() => user.id, { onDelete: "cascade" }),
    /** The imported old-site account that wrote the deck. Claiming that account sets `ownerId`. */
    legacyOwnerId: text("legacy_owner_id").references(() => legacyUser.id),
    name: text("name").notNull(),
    format: text("format").notNull(),
    description: text("description").notNull().default(""),
    /** private, unlisted or public. */
    visibility: text("visibility").notNull().default("private"),
    currentVersionId: integer("current_version_id"),
    /** Stars (1 to 4) mark a deck that did well in an event. Old decklists keep theirs. */
    stars: integer("stars").notNull().default(0),
    /** Firestore ID of an imported old-site decklist. */
    legacyId: text("legacy_id").unique(),
    /** Deleted decks are hidden, not removed: matches and registrations will point at their versions. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("deck_owner").on(t.ownerId), index("deck_visibility").on(t.visibility, t.updatedAt)],
);

/** A fixed list, created by each Save. Never edited. */
export const deckVersion = pgTable(
  "deck_version",
  {
    id: serial("id").primaryKey(),
    deckId: text("deck_id").notNull().references(() => deck.id, { onDelete: "cascade" }),
    versionNo: integer("version_no").notNull(),
    /** Ordered category names per section, including empty ones. */
    categories: jsonb("categories").$type<Record<string, string[]>>().notNull(),
    /** Entries reference card_version (and basic_art for basic lands) by ID. */
    entries: jsonb("entries").$type<StoredEntry[]>().notNull(),
    /** No rule problems in its format (online status not included). */
    legal: boolean("legal").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("deck_version_deck_no").on(t.deckId, t.versionNo),
    index("deck_version_entries").using("gin", t.entries.op("jsonb_path_ops")),
  ],
);

/** The working deck, stored 30 seconds after the last change. Not deck versions; the last 50 per user are kept. */
export const deckAutosave = pgTable(
  "deck_autosave",
  {
    id: serial("id").primaryKey(),
    ownerId: text("owner_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    /** Null for a deck that has never been saved. */
    deckId: text("deck_id").references(() => deck.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    format: text("format").notNull(),
    categories: jsonb("categories").$type<Record<string, string[]>>().notNull(),
    entries: jsonb("entries").$type<StoredEntry[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("deck_autosave_owner").on(t.ownerId, t.createdAt)],
);
