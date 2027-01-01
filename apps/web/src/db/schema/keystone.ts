import { integer, pgTable, text } from "drizzle-orm/pg-core";

/** Admins' ordered list of "Keystone Cards": a deck's art is the keystone card it has the most copies of (ties: the one higher up, position 0 first). */
export const keystoneCard = pgTable("keystone_card", {
  name: text("name").primaryKey(),
  position: integer("position").notNull(),
});
