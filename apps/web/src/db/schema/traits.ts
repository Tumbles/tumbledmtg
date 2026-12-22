import { boolean, integer, jsonb, pgTable, real, serial, text, timestamp, unique } from "drizzle-orm/pg-core";
import type { TraitResult } from "@/lib/traits/list";

/** One answer from the trait comparison page: the first side should score higher than the second. The traits or the decks are equal. */
export const traitPick = pgTable("trait_pick", {
  id: serial("id").primaryKey(),
  weight: real("weight").notNull(),
  hiTrait: text("hi_trait").notNull(),
  hiDeckVersionId: integer("hi_deck_version_id").notNull(),
  loTrait: text("lo_trait").notNull(),
  loDeckVersionId: integer("lo_deck_version_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Whether two versions of a card count as the same card for trait scores. Without an answer they do. */
export const traitVersionLink = pgTable(
  "trait_version_link",
  {
    id: serial("id").primaryKey(),
    versionA: integer("version_a").notNull(),
    versionB: integer("version_b").notNull(),
    same: boolean("same").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("trait_version_link_pair").on(t.versionA, t.versionB)],
);

/** A deck Brett left out of trait scoring: it is never asked about and its comparisons don't count, until he includes it again. */
export const traitExclusion = pgTable("trait_exclusion", {
  deckVersionId: integer("deck_version_id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A comparison Brett skipped: it says nothing about the scores and is never asked again. The sides are in no particular order. */
export const traitSkip = pgTable("trait_skip", {
  id: serial("id").primaryKey(),
  traitA: text("trait_a").notNull(),
  deckVersionA: integer("deck_version_a").notNull(),
  traitB: text("trait_b").notNull(),
  deckVersionB: integer("deck_version_b").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** The latest scores, worked out on the comparison page. One row, id 1. */
export const traitResult = pgTable("trait_result", {
  id: integer("id").primaryKey(),
  data: jsonb("data").$type<TraitResult>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
