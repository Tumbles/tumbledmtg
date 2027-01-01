import { readFileSync, statSync } from "node:fs";
import { cardsFileSchema, pictureUrl, type SiteCard } from "@tbld/cards";
import removedLandsFile from "./removed-lands.json";
import fixture from "@tbld/cards/fixture";
import { buildIndex, type SearchIndex } from "@tbld/search";

export interface Pool {
  cards: SiteCard[];
  index: SearchIndex;
  byName: Map<string, SiteCard>;
  generatedAt: string;
  backCosts: Record<string, string>;
}

let cache: { key: string; pool: Pool } | undefined;

/** The current card pool, from CARDS_JSON (output of `TbldPool export-site`) or the dev fixture. Reloads when the file changes. */
export function getPool(): Pool {
  const path = process.env.CARDS_JSON;
  const key = path ? `${path}:${statSync(path).mtimeMs}` : "fixture";
  if (cache?.key === key) return cache.pool;
  const file = cardsFileSchema.parse(path ? JSON.parse(readFileSync(path, "utf8")) : fixture);
  const pool: Pool = {
    cards: file.cards,
    index: buildIndex(file.cards),
    byName: new Map(file.cards.map((c) => [c.name.toLowerCase(), c])),
    generatedAt: file.generatedAt,
    backCosts: file.backCosts ?? {},
  };
  cache = { key, pool };
  return pool;
}

/** Changes whenever the card pool file does (a launch): caches of anything derived from the pool include it. */
export function poolVersion(): string {
  getPool();
  return cache!.key;
}

export function findCard(name: string): SiteCard | undefined {
  return getPool().byName.get(name.toLowerCase());
}

export const PICTURE_BASE = process.env.PICTURE_BASE_URL ?? "/pictures";
export const cardPictureUrl = (sha: string | null | undefined) => pictureUrl(PICTURE_BASE, sha);

/** Lands that old decklists contain but the current pool no longer has. Read off the type line of each card's last picture (the old XML agrees). */
export const removedLands: Set<string> = new Set((removedLandsFile as string[]).map((n) => n.toLowerCase()));

/** True for a land by the pool's type line (the front face's), or a land that has left the pool. */
export function isLandName(name: string): boolean {
  const c = findCard(name);
  return c ? /\bland\b/i.test(c.typeLine.split("//")[0]!) : removedLands.has(name.toLowerCase());
}

/** How deck art treats a card (lib/deck-art.ts): a basic land, or a land that has left the pool, is never picked; a nonbasic land loses ties. */
export function keystoneKind(name: string): "basic" | "land" | "other" {
  const c = findCard(name);
  if (!c) return removedLands.has(name.toLowerCase()) ? "basic" : "other";
  if (c.supertypes.includes("Basic") && c.types.includes("Land")) return "basic";
  return /\bland\b/i.test(c.typeLine.split("//")[0]!) ? "land" : "other";
}
