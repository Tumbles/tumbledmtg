import { and, desc, eq, ilike, not, or } from "drizzle-orm";
import type { Db } from "@/db";
import { deck, user } from "@/db/schema";
import { GUEST_DOMAIN } from "./guest";
import { PlayError } from "./play";
import { isAdmin } from "./tournaments";

export interface FoundUser {
  username: string;
  name: string;
  email: string;
  role: string | null;
  joined: Date;
}

/** Players whose username, display name or email contains `q` (newest first), or the newest players when `q` is empty. */
export async function searchUsers(db: Db, q: string): Promise<FoundUser[]> {
  const term = q.trim().replace(/[\%_]/g, (c) => `\${c}`);
  const rows = await db
    .select({ username: user.username, name: user.displayUsername, fallback: user.name, email: user.email, role: user.role, joined: user.createdAt })
    .from(user)
    .where(and(not(ilike(user.email, `%@${GUEST_DOMAIN}`)), term ? or(ilike(user.username, `%${term}%`), ilike(user.displayUsername, `%${term}%`), ilike(user.email, `%${term}%`)) : undefined))
    .orderBy(desc(user.createdAt))
    .limit(30);
  return rows.flatMap((r) => (r.username ? [{ username: r.username, name: r.name || r.fallback || r.username, email: r.email, role: r.role, joined: r.joined }] : []));
}

/** An admin sets a deck's stars (0 to 5). `ref` is a deck id or a link to the deck page. */
export async function setDeckStars(db: Db, adminId: string, ref: string, stars: number): Promise<{ name: string }> {
  if (!(await isAdmin(db, adminId))) throw new PlayError("Only admins can do that.", 403);
  if (!Number.isInteger(stars) || stars < 0 || stars > 5) throw new PlayError("Stars: 0 to 5.", 400);
  const id = ref.trim().replace(/[?#].*$/, "").replace(/\/+$/, "").split("/").pop() ?? "";
  const [d] = await db.update(deck).set({ stars }).where(eq(deck.id, id)).returning({ name: deck.name });
  if (!d) throw new PlayError("No deck with that id or link.", 404);
  return d;
}

/** An admin puts a public deck on TumbleBot's choice list, or takes it off. */
export async function setBotPick(db: Db, adminId: string, id: string, on: boolean): Promise<{ botPick: boolean }> {
  if (!(await isAdmin(db, adminId))) throw new PlayError("Only admins can do that.", 403);
  const [d] = await db.update(deck).set({ botPick: on }).where(eq(deck.id, id)).returning({ botPick: deck.botPick });
  if (!d) throw new PlayError("No deck with that id.", 404);
  return d;
}
