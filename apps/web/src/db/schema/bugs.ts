import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth";

/**
 * A bug report from the site or from the game client (lib/bug-reports.ts). `source` is site or game; `status` is open or done.
 * Game reports carry the match id and the game log in `details`.
 */
export const bugReport = pgTable(
  "bug_report",
  {
    id: text("id").primaryKey(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    source: text("source").notNull(),
    status: text("status").notNull().default("open"),
    message: text("message").notNull(),
    /** Set when the reporter was signed in to the site. */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    /** Display name: the account's, or for a game report the name the game client gave (not verified). */
    reporter: text("reporter"),
    pageUrl: text("page_url"),
    matchId: text("match_id"),
    userAgent: text("user_agent"),
    details: text("details"),
  },
  (t) => [index("bug_report_by_status").on(t.status, t.createdAt)],
);
