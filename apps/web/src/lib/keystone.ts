import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { keystoneCard } from "@/db/schema";
import { findCard } from "./cards";
import { PlayError } from "./play";
import { isAdmin } from "./tournaments";

/** The Keystone Cards in order (first = highest). */
export async function listKeystone(db: Db): Promise<string[]> {
  return (await db.select({ name: keystoneCard.name }).from(keystoneCard).orderBy(asc(keystoneCard.position))).map((r) => r.name);
}

async function needAdmin(db: Db, userId: string) {
  if (!(await isAdmin(db, userId))) throw new PlayError("Only admins can do that.", 403);
}

/** Adds a card (by name, as the pool spells it) at the end of the list. */
export async function addKeystone(db: Db, adminId: string, name: string): Promise<string[]> {
  await needAdmin(db, adminId);
  const card = findCard(name.trim());
  if (!card) throw new PlayError("No card with that name in the pool.", 404);
  const [m] = await db.select({ n: sql<number>`coalesce(max(${keystoneCard.position}), -1)` }).from(keystoneCard);
  await db.insert(keystoneCard).values({ name: card.name, position: (m?.n ?? -1) + 1 }).onConflictDoNothing();
  return listKeystone(db);
}

export async function removeKeystone(db: Db, adminId: string, name: string): Promise<string[]> {
  await needAdmin(db, adminId);
  await db.delete(keystoneCard).where(eq(keystoneCard.name, name));
  return listKeystone(db);
}

/** Sets the whole order; names not on the list are ignored and cards missing from `order` keep their place after the rest. */
export async function orderKeystone(db: Db, adminId: string, order: string[]): Promise<string[]> {
  await needAdmin(db, adminId);
  await db.transaction(async (tx) => {
    const have = (await tx.select({ name: keystoneCard.name }).from(keystoneCard).orderBy(asc(keystoneCard.position))).map((r) => r.name);
    const next = [...new Set(order.filter((n) => have.includes(n))), ...have.filter((n) => !order.includes(n))];
    for (const [i, name] of next.entries()) await tx.update(keystoneCard).set({ position: i }).where(eq(keystoneCard.name, name));
  });
  return listKeystone(db);
}
