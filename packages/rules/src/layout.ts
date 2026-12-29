import type { DeckList, StoredEntry } from "./deck";
import { getFormat, type CountedEntry, type FormatDef } from "./formats";

/** A basic land's copies of one art. */
export interface ArtCount {
  art: string | null;
  count: number;
}

/** One card in a section. `arts` is set for basic lands only; `count` is then the sum of the arts. */
export interface Row {
  id: string;
  name: string;
  count: number;
  arts: ArtCount[] | null;
}

export interface Category {
  id: string;
  name: string;
  rows: Row[];
}

export interface SectionState {
  /** Cards in no category, shown at the top of the section. */
  loose: Row[];
  categories: Category[];
}

/** The deck as the builder edits it. Immutable: every operation returns a new state. */
export interface DeckState {
  format: string;
  sections: Record<string, SectionState>;
}

/** A position in the deck: a section, a category (null = uncategorised) and an index in it (default: the end). */
export interface Place {
  section: string;
  category: string | null;
  index?: number;
}

let nextId = 0;
const newId = (p: string) => `${p}${++nextId}`;

export function emptyDeck(formatId: string): DeckState {
  const f = getFormat(formatId);
  const sections: Record<string, SectionState> = {};
  for (const s of f.sections) {
    sections[s.id] = { loose: [], categories: (f.startCategories[s.id] ?? []).map((name) => ({ id: newId("c"), name, rows: [] })) };
  }
  return { format: f.id, sections };
}

function groupRows(sec: SectionState, category: string | null): Row[] | undefined {
  return category === null ? sec.loose : sec.categories.find((c) => c.id === category)?.rows;
}

function withGroup(sec: SectionState, category: string | null, rows: Row[]): SectionState {
  return category === null ? { ...sec, loose: rows } : { ...sec, categories: sec.categories.map((c) => (c.id === category ? { ...c, rows } : c)) };
}

function withSection(state: DeckState, id: string, sec: SectionState): DeckState {
  return { ...state, sections: { ...state.sections, [id]: sec } };
}

export interface RowLocation {
  category: string | null;
  index: number;
  row: Row;
}

export function findRow(state: DeckState, section: string, pred: (r: Row) => boolean): RowLocation | null {
  const sec = state.sections[section];
  if (!sec) return null;
  const groups: [string | null, Row[]][] = [[null, sec.loose], ...sec.categories.map((c): [string, Row[]] => [c.id, c.rows])];
  for (const [category, rows] of groups) {
    const index = rows.findIndex(pred);
    if (index >= 0) return { category, index, row: rows[index]! };
  }
  return null;
}

export const findByName = (state: DeckState, section: string, name: string) => findRow(state, section, (r) => r.name.toLowerCase() === name.toLowerCase());
export const findById = (state: DeckState, section: string, id: string) => findRow(state, section, (r) => r.id === id);

function replaceRow(state: DeckState, section: string, loc: RowLocation, row: Row | null): DeckState {
  const sec = state.sections[section]!;
  const rows = [...groupRows(sec, loc.category)!];
  if (row) rows[loc.index] = row;
  else rows.splice(loc.index, 1);
  return withSection(state, section, withGroup(sec, loc.category, rows));
}

function bumpArt(row: Row, art: string | null | undefined, delta: number): Row {
  if (row.arts === null && art === undefined) return { ...row, count: row.count + delta };
  const arts = [...(row.arts ?? [{ art: null, count: row.count }])];
  const key = art === undefined ? highestArt(row) : art;
  const i = arts.findIndex((a) => a.art === key);
  if (i >= 0) arts[i] = { art: key, count: Math.max(0, arts[i]!.count + delta) };
  else if (delta > 0) arts.push({ art: key, count: delta });
  const kept = arts.filter((a) => a.count > 0);
  // A row at 0 keeps the art it last had, so that adding a copy back restores it.
  const next = kept.length > 0 || i < 0 ? kept : [arts[i]!];
  return { ...row, arts: next, count: kept.reduce((n, a) => n + a.count, 0) };
}

/** The art with the most copies: the one that a collapsed basic land row acts on. */
export function highestArt(row: Row): string | null {
  if (!row.arts?.length) return null;
  return row.arts.reduce((best, a) => (a.count > best.count ? a : best)).art;
}

/**
 * Adds one copy (or `n`). A card already in the section gets a copy on its existing row, which does not move;
 * otherwise a new row goes to `place`. `art` is given for basic lands.
 */
export function addCopy(state: DeckState, name: string, place: Place, art?: string | null, n = 1): DeckState {
  if (!state.sections[place.section]) return state;
  const existing = findByName(state, place.section, name);
  if (existing) return replaceRow(state, place.section, existing, bumpArt(existing.row, art, n));
  const sec = state.sections[place.section]!;
  const target = groupRows(sec, place.category) ? place.category : null;
  const rows = [...groupRows(sec, target)!];
  const row: Row = { id: newId("r"), name, count: n, arts: art === undefined ? null : [{ art, count: n }] };
  rows.splice(Math.min(place.index ?? rows.length, rows.length), 0, row);
  return withSection(state, place.section, withGroup(sec, target, rows));
}

function lowered(row: Row, art: string | null | undefined): Row {
  return bumpArt(row, row.arts ? (art === undefined ? highestArt(row) : art) : undefined, -1);
}

/**
 * Removes one copy of a row; for a basic land, of `art` or else of its highest-count art.
 * A row that is down to its last copy, or is at 0 already, disappears.
 */
export function removeCopy(state: DeckState, section: string, rowId: string, art?: string | null): DeckState {
  const loc = findById(state, section, rowId);
  if (!loc) return state;
  const row = lowered(loc.row, art);
  return replaceRow(state, section, loc, loc.row.count > 0 && row.count > 0 ? row : null);
}

/** Right-click: removes one copy but keeps the row when it reaches 0 (shown as 0, not counted). A row at 0 disappears. */
export function lowerCopy(state: DeckState, section: string, rowId: string, art?: string | null): DeckState {
  const loc = findById(state, section, rowId);
  if (!loc) return state;
  return replaceRow(state, section, loc, loc.row.count > 0 ? lowered(loc.row, art) : null);
}

/**
 * Drag of a deck row. Within its section the whole row moves to `to`; into another section one copy moves
 * (of `art`, or the highest-count art of a basic land).
 */
export function moveRow(state: DeckState, fromSection: string, rowId: string, to: Place, art?: string | null): DeckState {
  const loc = findById(state, fromSection, rowId);
  if (!loc || !state.sections[to.section]) return state;
  if (fromSection !== to.section) {
    const moved = loc.row.arts ? (art === undefined ? highestArt(loc.row) : art) : undefined;
    // A row at 0 moves as a row at 0.
    return addCopy(removeCopy(state, fromSection, rowId, moved), loc.row.name, to, moved, loc.row.count > 0 ? 1 : 0);
  }
  const sec = state.sections[fromSection]!;
  const target = groupRows(sec, to.category) ? to.category : null;
  let index = to.index ?? groupRows(sec, target)!.length;
  if (target === loc.category && index > loc.index) index--;
  const removed = replaceRow(state, fromSection, loc, null);
  const sec2 = removed.sections[fromSection]!;
  const rows = [...groupRows(sec2, target)!];
  rows.splice(Math.min(index, rows.length), 0, loc.row);
  return withSection(removed, fromSection, withGroup(sec2, target, rows));
}

export function addCategory(state: DeckState, section: string, name: string, id = newId("c")): { state: DeckState; id: string } {
  const sec = state.sections[section];
  if (!sec) return { state, id };
  return { state: withSection(state, section, { ...sec, categories: [...sec.categories, { id, name, rows: [] }] }), id };
}

export function renameCategory(state: DeckState, section: string, id: string, name: string): DeckState {
  const sec = state.sections[section];
  if (!sec) return state;
  return withSection(state, section, { ...sec, categories: sec.categories.map((c) => (c.id === id ? { ...c, name } : c)) });
}

/** Its cards become uncategorised, after the cards that already are. */
export function deleteCategory(state: DeckState, section: string, id: string): DeckState {
  const sec = state.sections[section];
  const cat = sec?.categories.find((c) => c.id === id);
  if (!sec || !cat) return state;
  return withSection(state, section, { loose: [...sec.loose, ...cat.rows], categories: sec.categories.filter((c) => c.id !== id) });
}

export function moveCategory(state: DeckState, section: string, id: string, toIndex: number): DeckState {
  const sec = state.sections[section];
  const from = sec?.categories.findIndex((c) => c.id === id) ?? -1;
  if (!sec || from < 0) return state;
  const cats = [...sec.categories];
  const [cat] = cats.splice(from, 1);
  cats.splice(Math.min(toIndex > from ? toIndex - 1 : toIndex, cats.length), 0, cat!);
  return withSection(state, section, { ...sec, categories: cats });
}

export function sortGroup(state: DeckState, section: string, category: string | null, compare: (a: string, b: string) => number): DeckState {
  const sec = state.sections[section];
  const rows = sec && groupRows(sec, category);
  if (!sec || !rows) return state;
  return withSection(state, section, withGroup(sec, category, [...rows].sort((a, b) => compare(a.name, b.name))));
}

export function sortAll(state: DeckState, compare: (a: string, b: string) => number): DeckState {
  let s = state;
  for (const [id, sec] of Object.entries(state.sections)) {
    s = sortGroup(s, id, null, compare);
    for (const c of sec.categories) s = sortGroup(s, id, c.id, compare);
  }
  return s;
}

/** Moves the deck to another format. Rows in a section the new format lacks go to its maybeboard (or main deck), uncategorised. */
export function changeFormat(state: DeckState, formatId: string): DeckState {
  const next = emptyDeck(formatId);
  const f = getFormat(formatId);
  const fallback = next.sections.maybe ? "maybe" : f.defaultSection;
  let out: DeckState = { format: f.id, sections: { ...next.sections } };
  for (const [id, sec] of Object.entries(state.sections)) if (out.sections[id]) out = withSection(out, id, sec);
  for (const [id, sec] of Object.entries(state.sections)) {
    if (next.sections[id]) continue;
    for (const row of [...sec.loose, ...sec.categories.flatMap((c) => c.rows)]) {
      for (const a of row.arts ?? [{ art: undefined, count: row.count }]) out = addCopy(out, row.name, { section: fallback, category: null }, a.art, a.count);
    }
  }
  return out;
}

export function sectionTotal(sec: SectionState | undefined): number {
  if (!sec) return 0;
  return [...sec.loose, ...sec.categories.flatMap((c) => c.rows)].reduce((n, r) => n + r.count, 0);
}

export function allRows(state: DeckState): { section: string; row: Row }[] {
  return Object.entries(state.sections).flatMap(([section, sec]) => [...sec.loose, ...sec.categories.flatMap((c) => c.rows)].map((row) => ({ section, row })));
}

/** For validation: one entry per row, except rows at 0. */
export function countedEntries(state: DeckState): CountedEntry[] {
  return allRows(state).filter(({ row }) => row.count > 0).map(({ section, row }) => ({ name: row.name, count: row.count, section }));
}

/** Copies in the deck (all sections except those outside the deck), by lower-cased name. Rows at 0 do not count. */
export function deckCounts(state: DeckState, format: FormatDef): Map<string, number> {
  const out = new Map<string, number>();
  for (const { section, row } of allRows(state)) {
    if (row.count === 0 || format.sections.find((s) => s.id === section)?.outside) continue;
    const k = row.name.toLowerCase();
    out.set(k, (out.get(k) ?? 0) + row.count);
  }
  return out;
}

export function toList(state: DeckState): DeckList {
  const categories: Record<string, string[]> = {};
  const entries: StoredEntry[] = [];
  const placeholders: NonNullable<DeckList["placeholders"]> = [];
  const add = (e: StoredEntry) => (e.count === 0 ? placeholders.push({ ...e, count: 0 }) : entries.push(e));
  for (const [section, sec] of Object.entries(state.sections)) {
    categories[section] = sec.categories.map((c) => c.name);
    const push = (rows: Row[], category: number | null) =>
      rows.forEach((row, position) => {
        if (row.arts) for (const a of row.arts) add({ name: row.name, count: a.count, section, category, position, art: a.art });
        else add({ name: row.name, count: row.count, section, category, position });
      });
    push(sec.loose, null);
    sec.categories.forEach((c, i) => push(c.rows, i));
  }
  return placeholders.length ? { categories, entries, placeholders } : { categories, entries };
}

/** Rebuilds the builder state. Entries of one card in one section merge into one row; unknown sections go through `changeFormat`. */
export function fromList(list: DeckList, formatId: string): DeckState {
  const sections: Record<string, SectionState> = {};
  const catIds: Record<string, string[]> = {};
  const all: StoredEntry[] = [...list.entries, ...(list.placeholders ?? [])];
  const sectionIds = new Set([...Object.keys(list.categories), ...all.map((e) => e.section)]);
  for (const id of sectionIds) {
    const cats = (list.categories[id] ?? []).map((name) => ({ id: newId("c"), name, rows: [] as Row[] }));
    catIds[id] = cats.map((c) => c.id);
    sections[id] = { loose: [], categories: cats };
  }
  let state: DeckState = { format: formatId, sections };
  const sorted = all.map((e, i) => ({ e, i })).sort((a, b) => a.e.position - b.e.position || a.i - b.i);
  // Insert each group's entries in position order; merging happens in addCopy.
  for (const { e } of sorted) {
    const category = e.category === null ? null : (catIds[e.section]?.[e.category] ?? null);
    state = addCopy(state, e.name, { section: e.section, category }, e.art ?? undefined, e.count);
  }
  const f = getFormat(formatId);
  for (const s of f.sections) if (!state.sections[s.id]) state = withSection(state, s.id, { loose: [], categories: [] });
  return [...sectionIds].some((id) => !f.sections.some((s) => s.id === id)) ? changeFormat(state, f.id) : { ...state, format: f.id };
}
