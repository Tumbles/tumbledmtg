import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray, isNull, max, ne, notInArray, or, sql } from "drizzle-orm";
import { getFormat, validate, type AutosaveInput, type DeckInput, type DeckList, type StoredEntry } from "@tbld/rules";
import type { SiteCard } from "@tbld/cards";
import { functionalKey } from "@tbld/cards/versioning";
import type { Db } from "@/db";
import { basicArt, card, cardAlias, cardVersion, deck, deckAutosave, deckVersion, leagueRun, legacyUser, match, matchPlayer, openGame, queueEntry, tournament, tournamentPlayer, user } from "@/db/schema";
import { findCard } from "./cards";

export const AUTOSAVE_LIMIT = 50;

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Conn = Db | Tx;

/** Thrown when someone tries to change or delete a published list: it is a public record. */
export class DeckLockedError extends Error {
  constructor() {
    super("A public decklist can't be changed. Use Edit a Copy to start from it.");
  }
}

/** The deck owner's name: the account's, or the old-site account's while nobody has claimed it. */
const ownerName = sql<string>`coalesce(${user.displayUsername}, ${user.username}, ${user.name}, ${legacyUser.username})`;

export const newDeckId = () => randomBytes(8).toString("base64url");

/** Ties each entry to the current version of its card (and a basic land's art) by ID. Unknown names get nulls. */
export async function resolveEntries(db: Db, entries: readonly StoredEntry[]): Promise<StoredEntry[]> {
  const names = [...new Set(entries.map((e) => e.name))];
  if (!names.length) return [];
  const direct = await db.select({ id: card.id, name: card.name }).from(card).where(inArray(card.name, names));
  const aliased = await db.select({ id: cardAlias.cardId, name: cardAlias.name }).from(cardAlias).where(inArray(cardAlias.name, names));
  const idOf = new Map([...aliased, ...direct].map((r) => [r.name, r.id]));
  const ids = [...new Set(idOf.values())];
  const versions = ids.length
    ? await db.selectDistinctOn([cardVersion.cardId], { id: cardVersion.id, cardId: cardVersion.cardId }).from(cardVersion)
        .where(inArray(cardVersion.cardId, ids)).orderBy(cardVersion.cardId, desc(cardVersion.versionNo))
    : [];
  const versionOf = new Map(versions.map((v) => [v.cardId, v.id]));
  const arts = ids.length ? await db.select().from(basicArt).where(inArray(basicArt.cardId, ids)) : [];
  const artOf = new Map(arts.map((a) => [`${a.cardId}:${a.picture}`, a.id]));
  return entries.map((e) => {
    const cardId = idOf.get(e.name) ?? null;
    return {
      ...e,
      cardId,
      cardVersionId: cardId === null ? null : (versionOf.get(cardId) ?? null),
      basicArtId: cardId !== null && e.art ? (artOf.get(`${cardId}:${e.art}`) ?? null) : null,
    };
  });
}

export function isLegal(format: string, list: DeckList): boolean {
  return validate(getFormat(format), list.entries, findCard).legal;
}

/** Same categories and entries, ignoring the IDs that the server fills in (jsonb doesn't keep key order). */
const entryKey = (e: StoredEntry) => [e.name, e.count, e.section, e.category, e.position, e.art ?? null];
const sameList = (a: DeckList, b: DeckList) =>
  JSON.stringify(Object.entries(a.categories).sort()) === JSON.stringify(Object.entries(b.categories).sort()) &&
  JSON.stringify(a.entries.map(entryKey)) === JSON.stringify(b.entries.map(entryKey));

/** Saving a personal deck under a name the player already used replaces those decks (soft-deleted, so matches that used them stay intact). Published lists are never touched. */
async function replaceSameName(tx: Conn, ownerId: string, name: string, keepId: string) {
  await tx.update(deck).set({ deletedAt: new Date() })
    .where(and(eq(deck.ownerId, ownerId), eq(deck.name, name), eq(deck.published, false), isNull(deck.deletedAt), ne(deck.id, keepId)));
}

export async function createDeck(db: Db, ownerId: string, input: DeckInput): Promise<string> {
  const id = newDeckId();
  const entries = await resolveEntries(db, input.list.entries);
  await db.transaction(async (tx) => {
    await tx.insert(deck).values({ id, ownerId, name: input.name, format: input.format, visibility: "private", description: input.description });
    const [v] = await tx.insert(deckVersion).values({ deckId: id, versionNo: 1, categories: input.list.categories, entries, placeholders: input.list.placeholders ?? [], legal: isLegal(input.format, input.list) }).returning({ id: deckVersion.id });
    await tx.update(deck).set({ currentVersionId: v!.id }).where(eq(deck.id, id));
    await replaceSameName(tx, ownerId, input.name, id);
  });
  return id;
}

/** Save: a new deck version when the list changed, and the deck's details. Null when the deck isn't the user's. A published list can't be saved. */
export async function saveDeck(db: Db, ownerId: string, id: string, input: DeckInput): Promise<{ versionNo: number } | null> {
  const [d] = await db.select().from(deck).where(and(eq(deck.id, id), eq(deck.ownerId, ownerId), isNull(deck.deletedAt)));
  if (!d) return null;
  if (d.published) throw new DeckLockedError();
  const [cur] = d.currentVersionId ? await db.select().from(deckVersion).where(eq(deckVersion.id, d.currentVersionId)) : [];
  const meta = { name: input.name, format: input.format, description: input.description, updatedAt: new Date() };
  const entries = await resolveEntries(db, input.list.entries);
  // Cards whose stored version is no longer the newest count as a change, so saving brings them up to date.
  const sameVersions = cur ? entries.every((e, i) => e.cardVersionId === (cur.entries[i]?.cardVersionId ?? null) || cur.entries[i]?.cardVersionId == null) : false;
  if (cur && sameVersions && cur.legal === isLegal(input.format, input.list) && sameList(input.list, cur)) {
    await db.transaction(async (tx) => {
      await tx.update(deck).set(meta).where(eq(deck.id, id));
      // Rows at 0 are not part of the list, so changing only them makes no new version
      await tx.update(deckVersion).set({ placeholders: input.list.placeholders ?? [] }).where(eq(deckVersion.id, cur.id));
      await replaceSameName(tx, ownerId, input.name, id);
    });
    return { versionNo: cur.versionNo };
  }
  const versionNo = (cur?.versionNo ?? 0) + 1;
  await db.transaction(async (tx) => {
    const [v] = await tx.insert(deckVersion).values({ deckId: id, versionNo, categories: input.list.categories, entries, placeholders: input.list.placeholders ?? [], legal: isLegal(input.format, input.list) }).returning({ id: deckVersion.id });
    await tx.update(deck).set({ ...meta, currentVersionId: v!.id }).where(eq(deck.id, id));
    await replaceSameName(tx, ownerId, input.name, id);
  });
  return { versionNo };
}

export async function deleteDeck(db: Db, ownerId: string, id: string): Promise<boolean> {
  const rows = await db.update(deck).set({ deletedAt: new Date() }).where(and(eq(deck.id, id), eq(deck.ownerId, ownerId), eq(deck.published, false), isNull(deck.deletedAt))).returning({ id: deck.id });
  return rows.length > 0;
}

/** A list published by hand that no league run (finished or not) or tournament has used, with no stars and not an old imported decklist. */
async function removableList(tx: Conn, ownerId: string, id: string, lock = false): Promise<boolean> {
  const q = tx.select().from(deck).where(and(eq(deck.id, id), eq(deck.ownerId, ownerId), eq(deck.published, true), isNull(deck.deletedAt)));
  const [d] = lock ? await q.for("update") : await q;
  if (!d || d.stars > 0 || d.legacyId || !d.sourceVersionId || d.eventKey) return false;
  const versions = (await tx.select({ id: deckVersion.id }).from(deckVersion).where(eq(deckVersion.deckId, id))).map((v) => v.id);
  const used = await Promise.all([
    tx.select({ n: sql<number>`1` }).from(leagueRun).where(or(eq(leagueRun.deckId, id), versions.length ? inArray(leagueRun.deckVersionId, versions) : undefined)).limit(1),
    tx.select({ n: sql<number>`1` }).from(tournamentPlayer).where(or(eq(tournamentPlayer.deckId, id), versions.length ? inArray(tournamentPlayer.deckVersionId, versions) : undefined)).limit(1),
  ]);
  return !used.some((r) => r.length > 0);
}

/** Whether the owner may remove this published list (the page shows its Delete button only then). */
export const canDeletePublishedList = (db: Db, ownerId: string, id: string) => removableList(db, ownerId, id);

/**
 * The owner removes a list they published by hand, for good (its versions go with it), so publishing the same version later makes a fresh one.
 * False when the list isn't theirs or something has used it.
 */
export async function deletePublishedList(db: Db, ownerId: string, id: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    if (!(await removableList(tx, ownerId, id, true))) return false;
    // Matches played with the list stay, without a deck link; a game or queue entry still waiting on it goes
    const versions = (await tx.select({ id: deckVersion.id }).from(deckVersion).where(eq(deckVersion.deckId, id))).map((v) => v.id);
    await tx.update(matchPlayer).set({ deckId: null, deckVersionId: null }).where(or(eq(matchPlayer.deckId, id), versions.length ? inArray(matchPlayer.deckVersionId, versions) : undefined));
    await tx.delete(openGame).where(or(eq(openGame.hostDeckId, id), versions.length ? inArray(openGame.hostDeckVersionId, versions) : undefined));
    await tx.delete(queueEntry).where(or(eq(queueEntry.deckId, id), versions.length ? inArray(queueEntry.deckVersionId, versions) : undefined));
    await tx.delete(deck).where(eq(deck.id, id));
    return true;
  });
}

const withoutMaybe =(c: Record<string, string[]>) => Object.fromEntries(Object.entries(c).filter(([section]) => section !== "maybe"));

/**
 * Publishes one version of a personal deck: a separate, locked copy in the public pool. Publishing the same version again returns the same list.
 * Only a list published by hand (`maybeboard`) keeps the deck's maybeboard; event lists never have one.
 * A list that is already published is returned as it is. Matches and events then point at the published copy, so later edits to the personal deck never touch it.
 */
export async function publishVersion(db: Conn, versionId: number, opts: { maybeboard?: boolean; now?: Date } = {}): Promise<{ deckId: string; versionId: number; created: boolean }> {
  const now = opts.now ?? new Date();
  const [row] = await db.select({ d: deck, v: deckVersion }).from(deckVersion).innerJoin(deck, eq(deck.id, deckVersion.deckId)).where(eq(deckVersion.id, versionId));
  if (!row) throw new Error("Unknown deck version.");
  if (row.d.published) return { deckId: row.d.id, versionId: row.v.id, created: false };
  // A version with no maybeboard is published once, whichever way it is published
  const keep = Boolean(opts.maybeboard) && row.v.entries.some((e) => e.section === "maybe");
  const where = and(eq(deck.sourceVersionId, versionId), eq(deck.withMaybe, keep), isNull(deck.eventKey));
  const [existing] = await db.select({ id: deck.id, cur: deck.currentVersionId }).from(deck).where(where);
  if (existing?.cur) return { deckId: existing.id, versionId: existing.cur, created: false };
  const id = newDeckId();
  // The unique index on the source version settles two publishes at once: the loser reads the winner's list.
  const [made] = await db.insert(deck).values({
    id, ownerId: row.d.ownerId, legacyOwnerId: row.d.legacyOwnerId, name: row.d.name, format: row.d.format, description: row.d.description,
    visibility: "public", published: true, sourceDeckId: row.d.id, sourceVersionId: versionId, withMaybe: keep, publishedAt: now,
  }).onConflictDoNothing().returning({ id: deck.id });
  if (!made) {
    const [won] = await db.select({ id: deck.id, cur: deck.currentVersionId }).from(deck).where(where);
    return { deckId: won!.id, versionId: won!.cur!, created: false };
  }
  const [v] = await db.insert(deckVersion).values({ deckId: id, versionNo: 1, categories: keep ? row.v.categories : withoutMaybe(row.v.categories), entries: keep ? row.v.entries : row.v.entries.filter((e) => e.section !== "maybe"), legal: row.v.legal }).returning({ id: deckVersion.id });
  await db.update(deck).set({ currentVersionId: v!.id }).where(eq(deck.id, id));
  return { deckId: id, versionId: v!.id, created: true };
}

/**
 * The public list of one player's entry in an event: always a new locked copy, owned by whoever played it, whether or not the deck was published before.
 * `key` names the entry, so asking again returns the list already made for it.
 */
async function publishEventList(db: Conn, versionId: number, key: string, userId: string): Promise<{ deckId: string; versionId: number }> {
  const [existing] = await db.select({ id: deck.id, cur: deck.currentVersionId }).from(deck).where(eq(deck.eventKey, key));
  if (existing?.cur) return { deckId: existing.id, versionId: existing.cur };
  const [row] = await db.select({ d: deck, v: deckVersion }).from(deckVersion).innerJoin(deck, eq(deck.id, deckVersion.deckId)).where(eq(deckVersion.id, versionId));
  if (!row) throw new Error("Unknown deck version.");
  const id = newDeckId();
  await db.insert(deck).values({
    id, ownerId: userId, name: row.d.name, format: row.d.format, description: row.d.description, visibility: "public", published: true,
    sourceDeckId: row.d.sourceDeckId ?? row.d.id, sourceVersionId: row.d.sourceVersionId ?? versionId, publishedAt: new Date(), eventKey: key,
  });
  const [v] = await db.insert(deckVersion).values({ deckId: id, versionNo: 1, categories: withoutMaybe(row.v.categories), entries: row.v.entries.filter((e) => e.section !== "maybe"), legal: row.v.legal }).returning({ id: deckVersion.id });
  await db.update(deck).set({ currentVersionId: v!.id }).where(eq(deck.id, id));
  return { deckId: id, versionId: v!.id };
}

/** Publishes the decks of a tournament's human players as it begins, and points their entries and matches at the public lists. TumbleBot's are never published. */
export async function publishTournamentDecks(db: Conn, tournamentId: string, playerIds: readonly number[]): Promise<void> {
  if (!playerIds.length) return;
  const rows = await db.select({ id: tournamentPlayer.id, userId: tournamentPlayer.userId, versionId: tournamentPlayer.deckVersionId }).from(tournamentPlayer)
    .where(and(inArray(tournamentPlayer.id, [...playerIds]), eq(tournamentPlayer.tournamentId, tournamentId), eq(tournamentPlayer.bot, false)));
  for (const r of rows) {
    if (!r.versionId || !r.userId) continue;
    const p = await publishEventList(db, r.versionId, `tournament:${r.id}`, r.userId);
    if (p.versionId === r.versionId) continue;
    await db.update(tournamentPlayer).set({ deckId: p.deckId, deckVersionId: p.versionId }).where(eq(tournamentPlayer.id, r.id));
    await db.update(matchPlayer).set({ deckId: p.deckId, deckVersionId: p.versionId })
      .where(and(eq(matchPlayer.userId, r.userId), eq(matchPlayer.deckVersionId, r.versionId), inArray(matchPlayer.matchId, db.select({ id: match.id }).from(match).where(eq(match.tournamentId, tournamentId)))));
  }
}

/** A league run's stars by its match wins: 3 wins one star, 4 two, 5 three, whatever its losses and however it ended. */
export const leagueStars = (wins: number) => Math.min(3, Math.max(0, wins - 2));

/** The same for a league run that ends: its deck is published, with the run's stars, and the run and its matches point at the public list. */
export async function publishRunDeck(db: Conn, runId: string): Promise<void> {
  const [run] = await db.select({ userId: leagueRun.userId, versionId: leagueRun.deckVersionId, wins: leagueRun.wins }).from(leagueRun).where(eq(leagueRun.id, runId));
  if (!run) return;
  const p = await publishEventList(db, run.versionId, `league:${runId}`, run.userId);
  await db.update(deck).set({ stars: leagueStars(run.wins) }).where(eq(deck.id, p.deckId));
  if (p.versionId === run.versionId) return;
  await db.update(leagueRun).set({ deckId: p.deckId, deckVersionId: p.versionId }).where(eq(leagueRun.id, runId));
  await db.update(matchPlayer).set({ deckId: p.deckId, deckVersionId: p.versionId }).where(eq(matchPlayer.leagueRunId, runId));
}

/** The owner publishes their deck's current version. Null when the deck isn't theirs (or is itself a published list). */
export async function publishDeck(db: Db, ownerId: string, id: string): Promise<{ deckId: string; created: boolean } | null> {
  const [d] = await db.select().from(deck).where(and(eq(deck.id, id), eq(deck.ownerId, ownerId), eq(deck.published, false), isNull(deck.deletedAt)));
  if (!d?.currentVersionId) return null;
  return db.transaction(async (tx) => {
    const r = await publishVersion(tx, d.currentVersionId!, { maybeboard: true });
    return { deckId: r.deckId, created: r.created };
  });
}

/** The lists published from a personal deck, newest first, with the version each was copied from. */
export async function publishedFrom(db: Conn, deckId: string): Promise<{ id: string; versionNo: number; publishedAt: Date }[]> {
  const rows = await db.select({ id: deck.id, versionNo: deckVersion.versionNo, publishedAt: deck.publishedAt })
    .from(deck).innerJoin(deckVersion, eq(deckVersion.id, deck.sourceVersionId)).where(and(eq(deck.sourceDeckId, deckId), eq(deck.published, true), isNull(deck.deletedAt))).orderBy(desc(deck.publishedAt));
  return rows.map((r) => ({ id: r.id, versionNo: r.versionNo, publishedAt: r.publishedAt! }));
}

export type DeckEventUse = ({ kind: "tournament"; id: string; name: string } | { kind: "league"; month: string }) & { byEvent: boolean };

/**
 * The tournament or league month a published list was played in. `byEvent` is true for the list the event itself published,
 * and false for a list its owner published by hand before entering it. Null for a list nobody has used in an event.
 */
export async function deckEventUse(db: Db, deckId: string): Promise<DeckEventUse | null> {
  const [d] = await db.select({ publishedAt: deck.publishedAt, eventKey: deck.eventKey }).from(deck).where(eq(deck.id, deckId));
  // A list an event published names that event, whatever it has been registered for since
  const [kind, ref] = d?.eventKey?.split(/:(.*)/) ?? [];
  if (kind === "tournament") {
    const [e] = await db.select({ id: tournament.id, name: tournament.name }).from(tournamentPlayer).innerJoin(tournament, eq(tournament.id, tournamentPlayer.tournamentId))
      .where(eq(tournamentPlayer.id, Number(ref)));
    if (e) return { kind, ...e, byEvent: true };
  }
  if (kind === "league") {
    const [e] = await db.select({ month: leagueRun.month }).from(leagueRun).where(eq(leagueRun.id, ref!));
    if (e) return { kind, month: e.month, byEvent: true };
  }
  const at = d?.publishedAt?.getTime() ?? 0;
  const [t] = await db.select({ id: tournament.id, name: tournament.name, startsAt: tournament.startsAt }).from(tournamentPlayer).innerJoin(tournament, eq(tournament.id, tournamentPlayer.tournamentId))
    .where(eq(tournamentPlayer.deckId, deckId)).orderBy(desc(tournament.startsAt)).limit(1);
  if (t) return { kind: "tournament", id: t.id, name: t.name, byEvent: at >= t.startsAt.getTime() };
  const [run] = await db.select({ month: leagueRun.month, startedAt: leagueRun.startedAt }).from(leagueRun).where(eq(leagueRun.deckId, deckId)).limit(1);
  return run ? { kind: "league", month: run.month, byEvent: at >= run.startedAt.getTime() } : null;
}

export interface LoadedDeck {
  id: string;
  /** Null for an old-site deck whose author hasn't claimed their account. */
  ownerId: string | null;
  /** The owner's account username (for the profile link); null while an old-site author has no account. */
  ownerUsername: string | null;
  owner: string;
  name: string;
  format: string;
  visibility: string;
  /** A published list: locked, public. */
  published: boolean;
  /** A published list that kept its maybeboard, which only a list published by hand does. */
  withMaybe: boolean;
  /** The personal deck a list was published from. */
  sourceDeckId: string | null;
  description: string;
  versionNo: number;
  stars: number;
  /** False when an older version was asked for. */
  current: boolean;
  updatedAt: Date;
  /** On TumbleBot's choice list (set by admins). */
  botPick: boolean;
  list: DeckList;
  /** Rows at 0 copies; given to the owner only, for the builder. */
  placeholders: NonNullable<DeckList["placeholders"]>;
}

/** A version whose decklist is public whatever the deck's visibility: registered in a tournament that has started, or played in a league run that has ended. */
async function decklistPublished(db: Db, versionId: number): Promise<boolean> {
  const [r] = await db.select({ id: tournamentPlayer.id }).from(tournamentPlayer).innerJoin(tournament, eq(tournament.id, tournamentPlayer.tournamentId))
    .where(and(eq(tournamentPlayer.deckVersionId, versionId), inArray(tournament.status, ["running", "finished"]))).limit(1);
  if (r) return true;
  const [run] = await db.select({ id: leagueRun.id }).from(leagueRun).where(and(eq(leagueRun.deckVersionId, versionId), eq(leagueRun.status, "ended"))).limit(1);
  return Boolean(run);
}

/** A deck with its current version (or version `versionNo`), if `viewerId` may see it (owner, not private, or published by a started tournament or an ended league run). */
export async function getDeck(db: Db, id: string, viewerId: string | null, versionNo?: number): Promise<LoadedDeck | null> {
  const [row] = await db
    .select({ d: deck, v: deckVersion, owner: ownerName, ownerUsername: user.username })
    .from(deck)
    .innerJoin(deckVersion, versionNo
      // A published list is a locked copy, so it only has its current version; earlier versions are for a personal deck
      ? or(and(eq(deck.published, false), eq(deckVersion.deckId, deck.id), eq(deckVersion.versionNo, versionNo)), and(eq(deck.published, true), eq(deckVersion.id, deck.currentVersionId)))
      : eq(deckVersion.id, deck.currentVersionId))
    .leftJoin(user, eq(user.id, deck.ownerId))
    .leftJoin(legacyUser, eq(legacyUser.id, deck.legacyOwnerId))
    .where(and(eq(deck.id, id), isNull(deck.deletedAt)));
  if (!row) return null;
  // A private deck is its owner's, except for a version whose decklist is published (a started tournament, an ended league run)
  if (row.d.visibility === "private" && (!viewerId || row.d.ownerId !== viewerId) && !(await decklistPublished(db, row.v.id))) return null;
  const { d, v } = row;
  return {
    id: d.id, ownerId: d.ownerId, owner: row.owner, ownerUsername: row.ownerUsername, name: d.name, format: d.format, visibility: d.visibility, published: d.published, withMaybe: d.withMaybe, sourceDeckId: d.sourceDeckId, description: d.description,
    versionNo: v.versionNo, stars: d.stars, current: v.id === d.currentVersionId, updatedAt: d.updatedAt, botPick: d.botPick, list: { categories: v.categories, entries: v.entries },
    placeholders: viewerId && d.ownerId === viewerId ? v.placeholders : [],
  };
}

export interface DeckSummary {
  id: string;
  name: string;
  format: string;
  visibility: string;
  owner: string;
  stars: number;
  botPick: boolean;
  updatedAt: Date;
  legal: boolean;
  entries: StoredEntry[];
}

function summaries(db: Db) {
  return db
    .select({
      id: deck.id, name: deck.name, format: deck.format, visibility: deck.visibility, stars: deck.stars, botPick: deck.botPick, updatedAt: deck.updatedAt,
      owner: ownerName, legal: deckVersion.legal, entries: deckVersion.entries,
    })
    .from(deck)
    .innerJoin(deckVersion, eq(deckVersion.id, deck.currentVersionId))
    .leftJoin(user, eq(user.id, deck.ownerId))
    .leftJoin(legacyUser, eq(legacyUser.id, deck.legacyOwnerId));
}

/** The user's personal decks (published lists are listed on their profile). */
export async function listMyDecks(db: Db, ownerId: string): Promise<DeckSummary[]> {
  return summaries(db).where(and(eq(deck.ownerId, ownerId), eq(deck.published, false), isNull(deck.deletedAt))).orderBy(desc(deck.updatedAt));
}

const time = (d: Date | null | undefined) => d?.getTime() ?? 0;

export type RankedDeck = DeckSummary & { lastPlayedAt: Date | null };

/** The user's decks, newest first by the later of the last change and the last time the user played it. */
export async function listMyDecksRecent(db: Db, ownerId: string): Promise<RankedDeck[]> {
  const decks = await listMyDecks(db, ownerId);
  const played = decks.length
    ? await db.select({ deckId: matchPlayer.deckId, at: max(match.createdAt) }).from(matchPlayer).innerJoin(match, eq(match.id, matchPlayer.matchId))
        .where(and(eq(matchPlayer.userId, ownerId), ne(match.status, "aborted"), inArray(matchPlayer.deckId, decks.map((d) => d.id)))).groupBy(matchPlayer.deckId)
    : [];
  const at = new Map(played.map((p) => [p.deckId, p.at]));
  const recent = (d: RankedDeck) => Math.max(time(d.updatedAt), time(d.lastPlayedAt));
  return decks.map((d) => ({ ...d, lastPlayedAt: at.get(d.id) ?? null })).sort((a, b) => recent(b) - recent(a));
}

/** Other people's public decks in `formats`: most stars first, then the latest ranked or tournament game, then the latest use or change. */
export async function listPublicDecksRanked(db: Db, viewerId: string, formats: readonly string[]): Promise<RankedDeck[]> {
  const decks = await summaries(db)
    .where(and(eq(deck.visibility, "public"), isNull(deck.deletedAt), or(isNull(deck.ownerId), ne(deck.ownerId, viewerId)), inArray(deck.format, [...formats])))
    .orderBy(desc(deckVersion.legal), desc(deck.stars), desc(deck.updatedAt)).limit(300);
  if (!decks.length) return [];
  const live = and(ne(match.status, "aborted"), inArray(matchPlayer.deckId, decks.map((d) => d.id)));
  const [used, ranked] = await Promise.all([
    db.select({ deckId: matchPlayer.deckId, at: max(match.createdAt) }).from(matchPlayer).innerJoin(match, eq(match.id, matchPlayer.matchId)).where(live).groupBy(matchPlayer.deckId),
    db.select({ deckId: matchPlayer.deckId, at: max(match.createdAt) }).from(matchPlayer).innerJoin(match, eq(match.id, matchPlayer.matchId))
      .where(and(live, or(eq(match.rated, true), eq(match.source, "tournament")))).groupBy(matchPlayer.deckId),
  ]);
  const usedAt = new Map(used.map((p) => [p.deckId, p.at]));
  const rankedAt = new Map(ranked.map((p) => [p.deckId, time(p.at)]));
  const recent = (d: RankedDeck) => Math.max(time(d.updatedAt), time(d.lastPlayedAt));
  return decks
    .map((d) => ({ ...d, lastPlayedAt: usedAt.get(d.id) ?? null }))
    .sort((a, b) => b.stars - a.stars || (rankedAt.get(b.id) ?? 0) - (rankedAt.get(a.id) ?? 0) || recent(b) - recent(a));
}

/** The public decks on TumbleBot's choice list in `formats`, the viewer's own included: most stars first, then the latest change. */
export async function listBotChoiceRanked(db: Db, formats: readonly string[]): Promise<RankedDeck[]> {
  const decks = await summaries(db)
    .where(and(eq(deck.botPick, true), eq(deck.visibility, "public"), isNull(deck.deletedAt), inArray(deck.format, [...formats])))
    .orderBy(desc(deck.stars), desc(deck.updatedAt));
  return decks.map((d) => ({ ...d, lastPlayedAt: null }));
}

export async function listPublicDecks(db: Db, format?: string, limit = 500): Promise<DeckSummary[]> {
  return summaries(db)
    .where(and(eq(deck.visibility, "public"), isNull(deck.deletedAt), format ? eq(deck.format, format) : undefined))
    .orderBy(desc(deck.updatedAt))
    .limit(limit);
}

/** Public decks whose current version plays the card (main deck or other deck sections, not the maybeboard). */
export async function publicDecksWithCard(db: Db, name: string): Promise<DeckSummary[]> {
  const rows = await summaries(db)
    .where(and(eq(deck.visibility, "public"), isNull(deck.deletedAt), sql`${deckVersion.entries} @> ${JSON.stringify([{ name }])}::jsonb`))
    .orderBy(desc(deck.updatedAt))
    .limit(50);
  return rows.filter((r) => r.entries.some((e) => e.name === name && e.section !== "maybe"));
}

export async function addAutosave(db: Db, ownerId: string, input: AutosaveInput): Promise<number> {
  if (input.deckId) {
    const [d] = await db.select({ id: deck.id }).from(deck).where(and(eq(deck.id, input.deckId), eq(deck.ownerId, ownerId)));
    if (!d) input = { ...input, deckId: null };
  }
  const [row] = await db
    .insert(deckAutosave)
    .values({ ownerId, deckId: input.deckId, name: input.name, format: input.format, categories: input.list.categories, entries: input.list.entries, placeholders: input.list.placeholders ?? [] })
    .returning({ id: deckAutosave.id });
  const keep = db.select({ id: deckAutosave.id }).from(deckAutosave).where(eq(deckAutosave.ownerId, ownerId)).orderBy(desc(deckAutosave.createdAt), desc(deckAutosave.id)).limit(AUTOSAVE_LIMIT);
  await db.delete(deckAutosave).where(and(eq(deckAutosave.ownerId, ownerId), notInArray(deckAutosave.id, keep)));
  return row!.id;
}

export async function listAutosaves(db: Db, ownerId: string) {
  return db
    .select({ id: deckAutosave.id, deckId: deckAutosave.deckId, name: deckAutosave.name, format: deckAutosave.format, createdAt: deckAutosave.createdAt })
    .from(deckAutosave)
    .where(eq(deckAutosave.ownerId, ownerId))
    .orderBy(desc(deckAutosave.createdAt), desc(deckAutosave.id));
}

export async function getAutosave(db: Db, ownerId: string, id: number) {
  const [row] = await db.select().from(deckAutosave).where(and(eq(deckAutosave.id, id), eq(deckAutosave.ownerId, ownerId)));
  return row ? { id: row.id, deckId: row.deckId, name: row.name, format: row.format, createdAt: row.createdAt, list: { categories: row.categories, entries: row.entries, placeholders: row.placeholders } } : null;
}

export interface VersionInfo {
  picture: string | null;
  /** The mana cost of that version. */
  cost: string;
  validFrom: string;
  current: boolean;
  /** The whole card at that version. */
  card: SiteCard;
  /** The card's newest version as the site has it (under its current name, so a renamed card can be followed). */
  latest: SiteCard;
}

/** For the card versions that a list uses: picture, date, and whether it is still the card's current version. */
export async function versionInfo(db: Db, entries: readonly StoredEntry[]): Promise<Map<number, VersionInfo>> {
  const ids = [...new Set(entries.map((e) => e.cardVersionId).filter((x): x is number => typeof x === "number"))];
  if (!ids.length) return new Map();
  const rows = await db.select({ id: cardVersion.id, cardId: cardVersion.cardId, versionNo: cardVersion.versionNo, validFrom: cardVersion.validFrom, data: cardVersion.data })
    .from(cardVersion).where(inArray(cardVersion.id, ids));
  const cardIds = [...new Set(rows.map((r) => r.cardId))];
  const all = await db.select({ cardId: cardVersion.cardId, versionNo: cardVersion.versionNo, data: cardVersion.data }).from(cardVersion)
    .where(inArray(cardVersion.cardId, cardIds)).orderBy(desc(cardVersion.versionNo));
  const newest = new Map<number, SiteCard>();
  for (const l of all) if (!newest.has(l.cardId)) newest.set(l.cardId, l.data);
  // Only functional differences (cost, types, P/T, rules text) make a version old; art changes don't.
  return new Map(rows.map((r) => {
    const n = newest.get(r.cardId);
    return [r.id, { picture: r.data.picture, cost: r.data.cost, validFrom: r.validFrom, current: !n || functionalKey(n) === functionalKey(r.data), card: r.data, latest: n ?? r.data }];
  }));
}
