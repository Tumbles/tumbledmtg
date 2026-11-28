import { readFileSync, statSync } from "node:fs";
import { cardsFileSchema, pictureUrl, type SiteCard } from "@tbld/cards";
import fixture from "@tbld/cards/fixture";
import { buildIndex, type SearchIndex } from "@tbld/search";

export interface Pool {
  cards: SiteCard[];
  index: SearchIndex;
  byName: Map<string, SiteCard>;
  generatedAt: string;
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
  };
  cache = { key, pool };
  return pool;
}

export function findCard(name: string): SiteCard | undefined {
  return getPool().byName.get(name.toLowerCase());
}

export const PICTURE_BASE = process.env.PICTURE_BASE_URL ?? "/pictures";
export const cardPictureUrl = (sha: string | null | undefined) => pictureUrl(PICTURE_BASE, sha);
