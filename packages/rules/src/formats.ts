import { isPlayableOnline, type SiteCard } from "@tbld/cards";

export interface SectionDef {
  id: string;
  label: string;
  min?: number;
  max?: number;
  /** Not part of the deck: ignored by validation, queues, leagues, tournaments and the game server. */
  outside?: boolean;
  /** Builder layout: "deck" sections stack in the middle column, "aside" sections sit at the right. */
  place: "deck" | "aside";
  /** The builder lets this section collapse to its header row. */
  collapsible?: boolean;
}

export interface FormatDef {
  id: string;
  name: string;
  sections: readonly SectionDef[];
  /** Where added cards go when no category is selected. */
  defaultSection: string;
  /** Categories that a new deck starts with. */
  startCategories: Readonly<Record<string, readonly string[]>>;
  /** Most copies of one card, across all deck sections. Basic lands are exempt. */
  copyLimit: number;
  /** Most copies of one legendary card. */
  legendaryLimit?: number;
  /** Format-specific checks. */
  extraChecks?: (ctx: CheckContext) => Problem[];
}

export interface Problem {
  kind: "rule" | "online";
  text: string;
  /** Cards to mark in the deck. */
  cards?: string[];
}

export interface CountedEntry {
  name: string;
  count: number;
  section: string;
}

export interface CheckContext {
  format: FormatDef;
  entries: readonly CountedEntry[];
  lookup: (name: string) => SiteCard | undefined;
}

const isBasic = (c: SiteCard | undefined) => Boolean(c?.supertypes.includes("Basic"));

export const STANDARD: FormatDef = {
  id: "standard",
  name: "Standard",
  sections: [
    { id: "main", label: "Main", min: 60, place: "deck" },
    { id: "side", label: "Sideboard", max: 15, place: "deck", collapsible: true },
    { id: "maybe", label: "Maybeboard", outside: true, place: "aside" },
  ],
  defaultSection: "main",
  startCategories: { main: ["Lands", "Stuff"] },
  copyLimit: 4,
};

export const DUPLEX: FormatDef = {
  id: "duplex",
  name: "Duplex",
  sections: [
    { id: "captain", label: "Captains", min: 1, max: 3, place: "deck" },
    { id: "main", label: "Main", min: 120, place: "deck" },
    { id: "maybe", label: "Maybeboard", outside: true, place: "aside" },
  ],
  defaultSection: "main",
  startCategories: { main: ["Lands", "Stuff"] },
  copyLimit: 2,
  legendaryLimit: 1,
  extraChecks: ({ entries, lookup }) => {
    const bad = entries
      .filter((e) => e.section === "captain")
      .filter((e) => {
        const c = lookup(e.name);
        return c && !(c.supertypes.includes("Legendary") && c.types.includes("Creature") && !c.subtypes.includes("Eldrazi"));
      })
      .map((e) => e.name);
    return bad.length ? [{ kind: "rule", text: `A captain must be a legendary creature that isn't an Eldrazi: ${bad.join(", ")}`, cards: bad }] : [];
  },
};

export const FORMATS: Readonly<Record<string, FormatDef>> = { standard: STANDARD, duplex: DUPLEX };
export const FORMAT_IDS = Object.keys(FORMATS);

export function getFormat(id: string): FormatDef {
  return FORMATS[id] ?? STANDARD;
}

export interface SectionCount {
  id: string;
  label: string;
  count: number;
  min?: number;
  max?: number;
}

export interface Validation {
  counts: SectionCount[];
  problems: Problem[];
  /** No rule problems. Online play also needs `playableOnline`. */
  legal: boolean;
  playableOnline: boolean;
  /** Names of cards to mark in the deck. */
  marked: Set<string>;
}

/** Checks a deck against its format. Runs in the browser while building and on the server on save. */
export function validate(format: FormatDef, entries: readonly CountedEntry[], lookup: (name: string) => SiteCard | undefined): Validation {
  const inDeck = entries.filter((e) => format.sections.some((s) => s.id === e.section && !s.outside));
  const problems: Problem[] = [];

  const counts = format.sections
    .filter((s) => !s.outside)
    .map((s) => ({ id: s.id, label: s.label, min: s.min, max: s.max, count: inDeck.filter((e) => e.section === s.id).reduce((n, e) => n + e.count, 0) }));
  for (const s of counts) {
    if (s.min !== undefined && s.count < s.min) problems.push({ kind: "rule", text: `${s.label} has ${s.count} cards; it needs at least ${s.min}.` });
    if (s.max !== undefined && s.count > s.max) problems.push({ kind: "rule", text: `${s.label} has ${s.count} cards; it can have at most ${s.max}.` });
  }

  const byName = new Map<string, number>();
  for (const e of inDeck) byName.set(e.name, (byName.get(e.name) ?? 0) + e.count);

  const unknown: string[] = [];
  const offline: string[] = [];
  for (const [name, n] of byName) {
    const c = lookup(name);
    if (!c) {
      unknown.push(name);
      continue;
    }
    if (!isPlayableOnline(c)) offline.push(name);
    if (isBasic(c)) continue;
    const legendary = c.supertypes.includes("Legendary");
    const limit = legendary && format.legendaryLimit !== undefined ? format.legendaryLimit : format.copyLimit;
    if (n > limit) problems.push({ kind: "rule", text: `${n} copies of ${name}; the limit is ${limit}${legendary && format.legendaryLimit !== undefined ? " for a legendary card" : ""}.`, cards: [name] });
  }
  if (unknown.length) problems.push({ kind: "rule", text: `Not in the card pool: ${unknown.join(", ")}`, cards: unknown });
  problems.push(...(format.extraChecks?.({ format, entries: inDeck, lookup }) ?? []));
  if (offline.length) problems.push({ kind: "online", text: `Can't be played online yet: ${offline.join(", ")}`, cards: offline });

  return {
    counts,
    problems,
    legal: !problems.some((p) => p.kind === "rule"),
    playableOnline: offline.length === 0 && unknown.length === 0,
    marked: new Set([...unknown, ...offline]),
  };
}

/** "Main 58/60 · Side 15/15". */
export function countLabel(s: SectionCount): string {
  if (s.min !== undefined && s.max !== undefined) return `${s.label} ${s.count} (${s.min}–${s.max})`;
  const limit = s.min ?? s.max;
  return limit === undefined ? `${s.label} ${s.count}` : `${s.label} ${s.count}/${limit}`;
}
