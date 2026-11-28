import { boolean, date, index, integer, jsonb, pgTable, serial, text, timestamp, unique } from "drizzle-orm/pg-core";
import type { SiteCard } from "@tbld/cards";

/** One row per card, under its current name. Fields that are not versioned live here, current value only. */
export const card = pgTable("card", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  status: text("status").notNull(),
  rarity: text("rarity").notNull(),
  tags: jsonb("tags").$type<string[]>().notNull(),
  related: jsonb("related").$type<string[]>().notNull(),
  isBasic: boolean("is_basic").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Earlier names of a card, so old links and old decks still resolve after a rename. */
export const cardAlias = pgTable("card_alias", {
  name: text("name").primaryKey(),
  cardId: integer("card_id").notNull().references(() => card.id),
});

/** A version is created when cost, type, P/T, text or picture changes. Never deleted or edited. */
export const cardVersion = pgTable(
  "card_version",
  {
    id: serial("id").primaryKey(),
    cardId: integer("card_id").notNull().references(() => card.id),
    versionNo: integer("version_no").notNull(),
    /** The full card as exported at this version. */
    data: jsonb("data").$type<SiteCard>().notNull(),
    gameHash: text("game_hash").notNull(),
    pictureSignature: text("picture_signature").notNull(),
    validFrom: date("valid_from", { mode: "string" }).notNull(),
    /** "import" for the current files, "backfill" for the replayed Cockatrice git history. */
    source: text("source").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("card_version_card_no").on(t.cardId, t.versionNo), index("card_version_card").on(t.cardId)],
);

/** Art choices for basic lands. Not card versions: choosing art does not change the card. */
export const basicArt = pgTable(
  "basic_art",
  {
    id: serial("id").primaryKey(),
    cardId: integer("card_id").notNull().references(() => card.id),
    artNo: integer("art_no").notNull(),
    picture: text("picture").notNull(),
    pictureFile: text("picture_file").notNull(),
  },
  (t) => [unique("basic_art_card_no").on(t.cardId, t.artNo), unique("basic_art_card_picture").on(t.cardId, t.picture)],
);
