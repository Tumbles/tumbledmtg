import { asc, desc, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { keystoneCard } from "@/db/schema";
import { placeInList, raiseToKeystone, type CardKind, type TierEntry } from "./deck-art";
import { findCard } from "./cards";
import { PlayError } from "./play";
import { isAdmin } from "./tournaments";

/** List pages keep each winner's art for an hour (keyed by the keystone list); any change to the list empties that memory so the next load shows the new art. */
export const deckArtCache = new Map<string, { at: number; sha: string | null }>();

/** The cards above tier 1, highest tier first and in list order within a tier. */
export async function listKeystone(db: Db): Promise<TierEntry[]> {
  return db.select({ name: keystoneCard.name, tier: keystoneCard.tier }).from(keystoneCard).orderBy(desc(keystoneCard.tier), asc(keystoneCard.position));
}

async function needAdmin(db: Db, userId: string) {
  if (!(await isAdmin(db, userId))) throw new PlayError("Only admins can do that.", 403);
}

/** Replaces the stored list (it is short: only the cards an admin has raised). */
async function save(db: Db, list: readonly TierEntry[]) {
  deckArtCache.clear();
  await db.transaction(async (tx) => {
    const keep = new Set(list.map((e) => e.name));
    for (const r of await tx.select({ name: keystoneCard.name }).from(keystoneCard)) if (!keep.has(r.name)) await tx.delete(keystoneCard).where(eq(keystoneCard.name, r.name));
    const pos = new Map<number, number>();
    for (const e of list) {
      const position = pos.get(e.tier) ?? 0;
      pos.set(e.tier, position + 1);
      await tx.insert(keystoneCard).values({ name: e.name, tier: e.tier, position }).onConflictDoUpdate({ target: keystoneCard.name, set: { tier: e.tier, position } });
    }
  });
  deckArtCache.clear(); // and again once the change is stored, for a page that loaded in between
}

/** A pickable card by the pool's spelling, or an error for a card that isn't in the pool or is a basic land. */
function pickable(name: string) {
  const card = findCard(name.trim());
  if (!card) throw new PlayError("No card with that name in the pool.", 404);
  if (card.supertypes.includes("Basic") && card.types.includes("Land")) throw new PlayError("Basic lands can't be keystone cards.", 400);
  return card;
}

/** Moves a card to `tier` (1 takes it off the list), to `index` among that tier's cards, the bottom when omitted. Nothing else moves. */
export async function moveKeystone(db: Db, adminId: string, name: string, tier: number, index?: number): Promise<TierEntry[]> {
  await needAdmin(db, adminId);
  const card = pickable(name);
  if (!Number.isInteger(tier) || tier < 1 || tier > 99) throw new PlayError("Tier must be 1 to 99.", 400);
  await save(db, placeInList(await listKeystone(db), card.name, tier, index));
  return listKeystone(db);
}

/** The deck page's "Change keystone card": raises the chosen card by the smallest step that makes it the deck's keystone card. */
export async function raiseKeystoneForDeck<T extends { name: string }>(db: Db, adminId: string, groups: readonly { name: string; cards: readonly T[] }[], kind: (name: string) => CardKind, name: string): Promise<TierEntry[]> {
  await needAdmin(db, adminId);
  const card = pickable(name);
  const next = raiseToKeystone(groups, kind, await listKeystone(db), card.name);
  if (!next) throw new PlayError("That card isn't in the main deck.", 400);
  await save(db, next);
  return listKeystone(db);
}
