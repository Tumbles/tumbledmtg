import { customType, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

/** A picture the player uploaded as their avatar (lib/avatars.ts): already resized and re-encoded as WebP. */
export const userAvatar = pgTable("user_avatar", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  data: bytea("data").notNull(),
  contentType: text("content_type").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
