import { desc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "@/db";
import { bugReport } from "@/db/schema";
import { PlayError } from "./play";
import { isAdmin } from "./tournaments";

const cut = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");

export interface BugInput {
  source: "site" | "game";
  message: string;
  userId?: string | null;
  reporter?: string;
  pageUrl?: string;
  matchId?: string;
  userAgent?: string;
  details?: string;
}

/** Stores a report; returns its id. */
export async function addBugReport(db: Db, i: BugInput): Promise<string> {
  const message = cut(i.message, 5000).trim();
  if (!message) throw new PlayError("Say what went wrong.", 400);
  const id = randomUUID();
  await db.insert(bugReport).values({
    id,
    source: i.source,
    message,
    userId: i.userId ?? null,
    reporter: cut(i.reporter, 100) || null,
    pageUrl: cut(i.pageUrl, 500) || null,
    matchId: cut(i.matchId, 100) || null,
    userAgent: cut(i.userAgent, 300) || null,
    details: cut(i.details, 200_000) || null,
  });
  return id;
}

export function listBugReports(db: Db, status: "open" | "done") {
  return db.select().from(bugReport).where(eq(bugReport.status, status)).orderBy(desc(bugReport.createdAt)).limit(200);
}

export async function setBugStatus(db: Db, adminId: string, id: string, status: string): Promise<void> {
  if (!(await isAdmin(db, adminId))) throw new PlayError("Only admins can do that.", 403);
  if (status !== "open" && status !== "done") throw new PlayError("Bad status.", 400);
  await db.update(bugReport).set({ status }).where(eq(bugReport.id, id));
}

/** At most `max` reports per key per hour (memory only; resets on restart). */
const hits = new Map<string, number[]>();
export function rateLimited(key: string, max = 10): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= max) { hits.set(key, recent); return true; }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) hits.clear();
  return false;
}
