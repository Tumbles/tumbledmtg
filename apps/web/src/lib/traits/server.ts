import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { functionalKey } from "@tbld/cards/versioning";
import type { StoredEntry } from "@tbld/rules";
import type { Db } from "@/db";
import { card, cardVersion, deck, deckVersion, legacyUser, traitExclusion, traitPick, traitResult, traitSkip, traitVersionLink, user } from "@/db/schema";
import { cardPictureUrl, findCard } from "../cards";
import { isLegal } from "../decks";
import { PlayError } from "../play";
import { isAdmin } from "../tournaments";
import { isCrossTrait, isTrait, TRAITS, WEIGHTS, type TraitResult, type TraitScores } from "./list";
import { answersKey, type TraitData } from "./model";

/** The comparison page belongs to Brett's account alone; other admins don't see it. */
export async function isTraitOwner(db: Db, userId: string | undefined): Promise<boolean> {
  if (!userId || !(await isAdmin(db, userId))) return false;
  const [u] = await db.select({ username: user.username }).from(user).where(eq(user.id, userId));
  return u?.username?.toLowerCase() === "tumbles";
}

const ownerName = sql<string>`coalesce(${user.displayUsername}, ${user.username}, ${user.name}, ${legacyUser.username}, '')`;

/** Everything the comparison page needs: public Standard lists (main decks only), their card versions and the answers so far. */
export async function traitData(db: Db): Promise<TraitData> {
  const picks = await db.select().from(traitPick).orderBy(traitPick.id);
  const links = await db.select().from(traitVersionLink).orderBy(traitVersionLink.id);
  const skips = await db.select().from(traitSkip).orderBy(traitSkip.id);
  const excluded = (await db.select().from(traitExclusion)).map((e) => e.deckVersionId);
  const used = new Set([...excluded, ...picks.flatMap((p) => [p.hiDeckVersionId, p.loDeckVersionId])]);
  const inPool = sql<boolean>`(${deck.deletedAt} is null and ${deck.visibility} = 'public' and ${deck.format} = 'standard' and ${deck.currentVersionId} = ${deckVersion.id})`;
  const rows = await db
    .select({ version: deckVersion.id, id: deck.id, name: deck.name, by: ownerName, entries: deckVersion.entries, categories: deckVersion.categories, format: deck.format, stars: deck.stars, open: inPool })
    .from(deckVersion).innerJoin(deck, eq(deck.id, deckVersion.deckId))
    .leftJoin(user, eq(user.id, deck.ownerId)).leftJoin(legacyUser, eq(legacyUser.id, deck.legacyOwnerId))
    .where(used.size ? sql`${inPool} or ${inArray(deckVersion.id, [...used])}` : inPool)
    .orderBy(desc(deck.updatedAt), deckVersion.id);

  const main = (entries: readonly StoredEntry[]) => {
    const m = new Map<number, number>();
    for (const e of entries) if (e.section === "main" && e.cardVersionId) m.set(e.cardVersionId, (m.get(e.cardVersionId) ?? 0) + e.count);
    return [...m].sort((a, b) => a[0] - b[0]);
  };
  const same = new Set<string>();
  const starred = new Set(rows.filter((r) => r.open && r.stars > 0).map((r) => JSON.stringify(main(r.entries))));
  const decks = rows.map((r) => {
    const cards = main(r.entries);
    const key = JSON.stringify(cards);
    const pool = r.open && cards.length > 0 && !same.has(key);
    if (r.open) same.add(key);
    return { version: r.version, id: r.id, name: r.name, by: r.by, pool, legal: isLegal(r.format, { categories: r.categories, entries: r.entries }), starred: starred.has(key), cards };
  });

  const ids = [...new Set([...decks.flatMap((d) => d.cards.map((c) => c[0])), ...links.flatMap((l) => [l.versionA, l.versionB])])];
  const pickCols = { id: cardVersion.id, card: cardVersion.cardId, no: cardVersion.versionNo, from: cardVersion.validFrom, data: cardVersion.data };
  const inDecks = ids.length ? await db.select(pickCols).from(cardVersion).where(inArray(cardVersion.id, ids)) : [];
  const cardIds = [...new Set(inDecks.map((v) => v.card))];
  const newest = cardIds.length
    ? await db.selectDistinctOn([cardVersion.cardId], pickCols).from(cardVersion).where(inArray(cardVersion.cardId, cardIds)).orderBy(cardVersion.cardId, desc(cardVersion.versionNo))
    : [];
  const names = cardIds.length ? await db.select({ id: card.id, name: card.name }).from(card).where(inArray(card.id, cardIds)) : [];
  const versions: TraitData["versions"] = {};
  const classOf = new Map<string, number>();
  for (const v of [...new Map([...inDecks, ...newest].map((x) => [x.id, x])).values()].sort((a, b) => a.no - b.no)) {
    const key = `${v.card}:${functionalKey(v.data)}`;
    if (!classOf.has(key)) classOf.set(key, v.id);
    const back = v.data.backFace?.picture;
    versions[v.id] = {
      card: v.card, no: v.no, cls: classOf.get(key)!, name: v.data.name, cost: v.data.cost, from: v.from,
      pic: cardPictureUrl(v.data.picture) ?? null, pic2: back && back !== v.data.picture ? (cardPictureUrl(back) ?? null) : null,
      land: /\bland\b/i.test(v.data.typeLine.split("//")[0]!),
    };
  }
  return {
    decks, versions,
    latest: Object.fromEntries(newest.map((v) => [v.card, v.id])),
    gone: names.filter((c) => !findCard(c.name)).map((c) => c.id),
    picks: picks.map((p) => ({ id: p.id, weight: p.weight, hi: { trait: p.hiTrait, deck: p.hiDeckVersionId }, lo: { trait: p.loTrait, deck: p.loDeckVersionId } })),
    links: links.map((l) => ({ a: l.versionA, b: l.versionB, same: l.same })),
    skips: skips.map((s) => ({ id: s.id, a: { trait: s.traitA, deck: s.deckVersionA }, b: { trait: s.traitB, deck: s.deckVersionB } })),
    excluded,
  };
}

const int = (v: unknown) => {
  if (!Number.isInteger(v) || (v as number) <= 0) throw new PlayError("Bad request.");
  return v as number;
};

/** The two sides of a comparison, checked: two decks on one trait, or two traits of one deck. */
async function sides(db: Db, first: unknown, second: unknown) {
  const side = (v: unknown) => {
    const s = (v ?? {}) as Record<string, unknown>;
    if (!isTrait(s.trait)) throw new PlayError("Unknown trait.");
    return { trait: s.trait, deck: int(s.deck) };
  };
  const hi = side(first);
  const lo = side(second);
  const decks = hi.trait === lo.trait && hi.deck !== lo.deck;
  const traits = hi.trait !== lo.trait && hi.deck === lo.deck && isCrossTrait(hi.trait) && isCrossTrait(lo.trait);
  if (!decks && !traits) throw new PlayError("Compare two decks on one trait, or two traits of one deck.");
  const found = await db.select({ id: deckVersion.id }).from(deckVersion).where(inArray(deckVersion.id, [hi.deck, lo.deck]));
  if (found.length !== new Set([hi.deck, lo.deck]).size) throw new PlayError("That deck is gone.");
  return [hi, lo] as const;
}

export async function addPick(db: Db, b: Record<string, unknown>): Promise<{ id: number }> {
  const weight = Number(b.weight);
  if (!(WEIGHTS as readonly number[]).includes(weight)) throw new PlayError("Unknown weight.");
  const [hi, lo] = await sides(db, b.hi, b.lo);
  const [row] = await db.insert(traitPick).values({ weight, hiTrait: hi.trait, hiDeckVersionId: hi.deck, loTrait: lo.trait, loDeckVersionId: lo.deck }).returning({ id: traitPick.id });
  return row!;
}

export async function removePick(db: Db, id: unknown): Promise<void> {
  await db.delete(traitPick).where(eq(traitPick.id, int(id)));
}

export async function addSkip(db: Db, v: Record<string, unknown>): Promise<{ id: number }> {
  const [a, b] = await sides(db, v.a, v.b);
  const [row] = await db.insert(traitSkip).values({ traitA: a.trait, deckVersionA: a.deck, traitB: b.trait, deckVersionB: b.deck }).returning({ id: traitSkip.id });
  return row!;
}

export async function removeSkip(db: Db, id: unknown): Promise<void> {
  await db.delete(traitSkip).where(eq(traitSkip.id, int(id)));
}

export async function linkVersions(db: Db, b: Record<string, unknown>): Promise<void> {
  const [versionA, versionB] = [int(b.a), int(b.b)].sort((x, y) => x - y) as [number, number];
  const same = b.same === true;
  const rows = await db.select({ card: cardVersion.cardId }).from(cardVersion).where(inArray(cardVersion.id, [versionA, versionB]));
  if (rows.length !== 2 || rows[0]!.card !== rows[1]!.card) throw new PlayError("Those aren't two versions of one card.");
  await db.insert(traitVersionLink).values({ versionA, versionB, same }).onConflictDoUpdate({ target: [traitVersionLink.versionA, traitVersionLink.versionB], set: { same } });
}

export async function unlinkVersions(db: Db, b: Record<string, unknown>): Promise<void> {
  const [versionA, versionB] = [int(b.a), int(b.b)].sort((x, y) => x - y) as [number, number];
  await db.delete(traitVersionLink).where(and(eq(traitVersionLink.versionA, versionA), eq(traitVersionLink.versionB, versionB)));
}

export async function excludeDeck(db: Db, b: Record<string, unknown>): Promise<void> {
  const deckVersionId = int(b.deck);
  if (b.excluded !== true) return void (await db.delete(traitExclusion).where(eq(traitExclusion.deckVersionId, deckVersionId)));
  const [found] = await db.select({ id: deckVersion.id }).from(deckVersion).where(eq(deckVersion.id, deckVersionId));
  if (!found) throw new PlayError("That deck is gone.");
  await db.insert(traitExclusion).values({ deckVersionId }).onConflictDoNothing();
}

/** Stores the scores, unless the answers have changed since they were worked out. */
export async function saveResult(db: Db, v: unknown, key: unknown): Promise<{ saved: boolean }> {
  const src = (v ?? {}) as Record<string, { top?: unknown; cards?: unknown }>;
  const data: TraitResult = {};
  for (const { id } of TRAITS) {
    const t = src[id];
    const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;
    if (!t || !ok(t.top) || !t.cards || typeof t.cards !== "object") throw new PlayError("Bad scores.");
    data[id] = { top: t.top, cards: Object.fromEntries(Object.entries(t.cards).filter(([k, n]) => /^\d+$/.test(k) && ok(n))) as Record<string, number> };
  }
  const now = answersKey({
    picks: await db.select({ id: traitPick.id }).from(traitPick).orderBy(traitPick.id),
    links: (await db.select().from(traitVersionLink)).map((l) => ({ a: l.versionA, b: l.versionB, same: l.same })),
    excluded: (await db.select().from(traitExclusion)).map((e) => e.deckVersionId),
  });
  if (key !== now) return { saved: false };
  await db.insert(traitResult).values({ id: 1, data }).onConflictDoUpdate({ target: traitResult.id, set: { data, updatedAt: new Date() } });
  return { saved: true };
}

/** The scores with today's card names, for the deckbuilder. */
export async function traitScores(db: Db): Promise<TraitScores> {
  const [row] = await db.select().from(traitResult).where(eq(traitResult.id, 1));
  if (!row) return {};
  const ids = [...new Set(Object.values(row.data).flatMap((t) => Object.keys(t.cards).map(Number)))];
  const names = new Map(ids.length ? (await db.select({ id: card.id, name: card.name }).from(card).where(inArray(card.id, ids))).map((c) => [String(c.id), c.name.toLowerCase()]) : []);
  return Object.fromEntries(Object.entries(row.data).map(([id, t]) => [id, {
    top: t.top,
    cards: Object.fromEntries(Object.entries(t.cards).flatMap(([c, n]) => (names.has(c) ? [[names.get(c)!, n]] : []))),
  }]));
}
