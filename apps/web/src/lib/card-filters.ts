/** The filter buttons shared by the deckbuilders and the card search page: their state, the query they add and their URL form. */
import type { SiteCard } from "@tbld/cards";
import { indexCard, type SearchIndex } from "@tbld/search";
import { cardTrait, isTrait, TRAITS, type TraitScores } from "./traits/list";

export const COLOURS = ["W", "U", "B", "R", "G", "C"] as const;
export const COLOR_MODES = ["playable", "exact", "including"] as const;
export const STATS = [
  { key: "mv", label: "Mana value" },
  { key: "pow", label: "Power" },
  { key: "tou", label: "Toughness" },
] as const;

export type StatKey = (typeof STATS)[number]["key"];

/** How results are ordered: "normal" is the search's own order; the rest go from highest to lowest. */
export const SORTS = [
  { key: "side", label: "Sideboard Card" },
  { key: "mv", label: "Mana value" },
  { key: "pow", label: "Power" },
  { key: "tou", label: "Toughness" },
] as const;
/** "trait:<id>" sorts by that trait's score: what the card adds in the main deck and the sideboard together. */
export type SortKey = "normal" | (typeof SORTS)[number]["key"] | `trait:${string}`;
/** Every option of the sort menu after "normal": the sideboard score, the stats, then the traits: Aggro, the other core traits, then the non-core ones. */
export const sortOptions = (): { key: SortKey; label: string }[] => [...SORTS, ...[...TRAITS].sort((a, b) => Number(!!b.color) - Number(!!a.color) || Number(b.id === "aggro") - Number(a.id === "aggro")).map((t) => ({ key: `trait:${t.id}` as const, label: `${t.name} score` }))];
export const sortFromParam = (v: string | string[] | undefined): SortKey => sortOptions().find((o) => o.key === v)?.key ?? "normal";
export const traitSort = (sort: SortKey): string | null => (sort.startsWith("trait:") && isTrait(sort.slice(6)) ? sort.slice(6) : null);

/** Sideboard scores by lower-case card name (lib/side-scores.ts). */
export type SideScores = Record<string, number>;
/** What the sorts by score need, loaded from the server. */
export interface SortScores {
  traits?: TraitScores | null;
  side?: SideScores | null;
}

/** The cards highest to lowest by the sort; cards without a value for it (lands by power) follow in their original order. "normal" returns the list as it is. */
export function sortCards<T extends SiteCard>(cards: readonly T[], sort: SortKey, { traits, side }: SortScores = {}): readonly T[] {
  if (sort === "normal") return cards;
  const trait = traitSort(sort);
  if ((trait !== null && !traits) || (sort === "side" && !side)) return cards;
  const value = (c: T): number | null => {
    if (trait !== null) return cardTrait(traits!, trait, c.name) || null;
    if (sort === "side") return side![c.name.toLowerCase()] ?? null;
    return indexCard(c)[sort as StatKey];
  };
  const rows = cards.map((card) => ({ card, v: value(card) }));
  return [...rows.filter((r) => r.v !== null).sort((a, b) => b.v! - a.v!), ...rows.filter((r) => r.v === null)].map((r) => r.card);
}
/** Minimum and maximum; null = no limit on that side. */
export type Range = [number | null, number | null];
export type Bounds = Record<StatKey, [number, number]>;

export interface Filters {
  colors: string[];
  colorMode: (typeof COLOR_MODES)[number];
  types: string[];
  notTypes: string[];
  mv: Range;
  pow: Range;
  tou: Range;
}
export const NO_FILTERS: Filters = { colors: [], colorMode: "playable", types: [], notTypes: [], mv: [null, null], pow: [null, null], tou: [null, null] };

export const statsActive = (f: Filters) => STATS.some(({ key }) => f[key][0] !== null || f[key][1] !== null);
export const filtersActive = (f: Filters) => f.colors.length > 0 || f.types.length > 0 || f.notTypes.length > 0 || statsActive(f);

/** The filter buttons as a query that results must also match. */
export function filterQuery(f: Filters): string {
  const parts: string[] = [];
  if (f.colors.length) {
    const letters = f.colors.filter((c) => c !== "C").join("").toLowerCase();
    const colourless = f.colors.includes("C");
    if (!letters) parts.push("c:c");
    else if (f.colorMode === "playable") parts.push(`c<=${letters}`);
    else parts.push(colourless ? `(${f.colorMode === "exact" ? "c=" : "c>="}${letters} or c:c)` : `${f.colorMode === "exact" ? "c=" : "c>="}${letters}`);
  }
  if (f.types.length) parts.push(`(${f.types.map((t) => `t:"${t}"`).join(" or ")})`);
  for (const t of f.notTypes) parts.push(`-t:"${t}"`);
  for (const { key } of STATS) {
    const [lo, hi] = f[key];
    if (lo !== null) parts.push(`${key}>=${lo}`);
    if (hi !== null) parts.push(`${key}<=${hi}`);
  }
  return parts.join(" ");
}

export function filterParams(f: Filters): Record<string, string> {
  const p: Record<string, string> = {};
  if (f.colors.length) p.c = f.colors.join("");
  if (f.colors.length && f.colorMode !== "playable") p.cm = f.colorMode;
  if (f.types.length) p.types = f.types.join(",");
  if (f.notTypes.length) p.nottypes = f.notTypes.join(",");
  for (const { key } of STATS) {
    const [lo, hi] = f[key];
    if (lo !== null || hi !== null) p[key] = `${lo ?? ""}~${hi ?? ""}`;
  }
  return p;
}

export function filtersFromParams(p: Record<string, string | string[] | undefined>): Filters {
  const str = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : "");
  // Type names go into a quoted search term, so anything else is dropped
  const list = (k: string) => str(k).split(",").filter((t) => /^[\p{L}' -]+$/u.test(t));
  const num = (v: string | undefined) => (v && /^-?\d+$/.test(v) ? Number(v) : null);
  const range = (k: string): Range => {
    const [lo, hi] = str(k).split("~");
    return [num(lo), num(hi)];
  };
  return {
    colors: COLOURS.filter((c) => str("c").includes(c)),
    colorMode: COLOR_MODES.find((m) => m === str("cm")) ?? "playable",
    types: list("types"),
    notTypes: list("nottypes"),
    mv: range("mv"),
    pow: range("pow"),
    tou: range("tou"),
  };
}

/** The ends of the stat sliders: the lowest and highest values in the pool. */
export function statBounds(cards: readonly SiteCard[]): Bounds {
  const bounds: Bounds = { mv: [0, 1], pow: [0, 1], tou: [0, 1] };
  for (const c of cards.map(indexCard)) {
    for (const { key } of STATS) {
      const v = c[key];
      if (v === null) continue;
      bounds[key] = [Math.min(bounds[key][0], Math.floor(v)), Math.max(bounds[key][1], Math.ceil(v))];
    }
  }
  return bounds;
}

/** Card types and supertypes, the most common first. */
export function typeOptions(cards: readonly SiteCard[]): string[] {
  const n = new Map<string, number>();
  for (const c of cards) for (const t of [...c.types, ...c.supertypes.filter((s) => s !== "Basic")]) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([t]) => t);
}

/** NEW, ADDED, CHANGED, then content tags (PLUSCOUNTER), then tags that are a card type or subtype (HYDRA), each alphabetical. */
export function orderedTags({ entries, allTags }: SearchIndex): string[] {
  const first = ["new", "added", "changed"];
  const typeWords = new Set(entries.flatMap((e) => e.typeLc.split(/[^\p{L}]+/u).filter(Boolean)));
  const rest = [...allTags].filter((t) => !first.includes(t)).sort();
  return [...first.filter((t) => allTags.has(t)), ...rest.filter((t) => !typeWords.has(t)), ...rest.filter((t) => typeWords.has(t))];
}

/** The Text button: adds `text:""` to the query and says where the cursor goes, between the quotes. */
export function withTextTerm(query: string): { query: string; cursor: number } {
  const next = `${query}${query && !/\s$/.test(query) ? " " : ""}text:""`;
  return { query: next, cursor: next.length - 1 };
}

const tagTerm = (tag: string) => (/\s/.test(tag) ? `"${tag}"` : tag);

/** How the query already filters by a tag: "on" (searched for), "not" (left out) or null. */
export function tagState(query: string, tag: string): "on" | "not" | null {
  const t = tagTerm(tag);
  const words = query.toLowerCase().split(/\s+/);
  if (words.includes(`-is:${t}`) || words.includes(`-tag:${t}`)) return "not";
  return words.includes(`is:${t}`) || words.includes(`tag:${t}`) ? "on" : null;
}

/** Picking a tag: adds `is:tag` (or `-is:tag`), replacing the opposite term; picking what is already there removes it. */
export function withTag(query: string, tag: string, exclude: boolean): string {
  const t = tagTerm(tag);
  const rest = query
    .split(/(\s+)/)
    .filter((w) => ![`is:${t}`, `tag:${t}`, `-is:${t}`, `-tag:${t}`].includes(w.toLowerCase()))
    .join("")
    .trim();
  if (tagState(query, tag) === (exclude ? "not" : "on")) return rest;
  return `${rest} ${exclude ? "-" : ""}is:${t}`.trimStart();
}
