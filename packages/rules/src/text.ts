import type { SiteCard } from "@tbld/cards";
import { artLabel, type DeckList } from "./deck";
import type { FormatDef } from "./formats";

export const isBasicLand = (c: SiteCard) => c.supertypes.includes("Basic") && c.types.includes("Land");

/** The art that a basic land gets when none is chosen; undefined for other cards. */
export function defaultArt(c: SiteCard): string | null | undefined {
  return isBasicLand(c) ? (c.picture ?? c.basicVersions?.[0]?.picture ?? null) : undefined;
}

export interface ImportedLine {
  name: string;
  count: number;
  section: string;
  art?: string | null;
}

export interface ImportResult {
  lines: ImportedLine[];
  /** Names that match no card in the pool. They are imported as given. */
  unknown: string[];
}

type Lookup = (name: string) => SiteCard | undefined;

const HEADERS: [RegExp, string][] = [
  [/^(main|main ?deck|deck|mainboard)$/, "main"],
  [/^(side|sideboard)$/, "side"],
  [/^(maybe|maybeboard|considering)$/, "maybe"],
  [/^(captains?|commanders?)$/, "captain"],
];

/** A section the format lacks: a sideboard becomes the captains (Duplex has no sideboard), anything else the maybeboard. */
function fit(section: string, format: FormatDef): string {
  const has = (id: string) => format.sections.some((s) => s.id === id);
  if (has(section)) return section;
  if (section === "side" && has("captain")) return "captain";
  if (section === "captain" && has("side")) return "side";
  return has("maybe") ? "maybe" : format.defaultSection;
}

function resolve(raw: string, lookup: Lookup): { name: string; art?: string | null; known: boolean } {
  const stripped = raw.replace(/^TBLD\s+/i, "");
  for (const cand of [raw, stripped]) {
    const c = lookup(cand);
    if (c) return { name: c.name, art: defaultArt(c), known: true };
    // "Plains 32", and "Plains32" as the old site wrote it
    const m = cand.match(/^(.*?\D)\s*(\d+)$/);
    const basic = m ? lookup(m[1]!) : undefined;
    if (basic && isBasicLand(basic)) {
      const i = (basic.basicVersions ?? []).findIndex((v, idx) => Number(artLabel(v.pictureFile, idx)) === Number(m![2]));
      return { name: basic.name, art: i >= 0 ? basic.basicVersions![i]!.picture : defaultArt(basic), known: true };
    }
  }
  return { name: stripped, known: false };
}

/**
 * Reads a plain-text list ("4 Searing Touch", "4x Searing Touch") or a Cockatrice one ("4 TBLD Searing Touch",
 * "SB: 2 TBLD …"). Header lines ("Sideboard", "Maybeboard", "Captains", optionally after "//") switch section.
 */
export function parseDeckText(text: string, format: FormatDef, lookup: Lookup): ImportResult {
  const lines: ImportedLine[] = [];
  const unknown = new Set<string>();
  let section = format.defaultSection;
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line) continue;
    const header = line.replace(/^(\/\/|#)\s*/, "").replace(/:$/, "").trim().toLowerCase();
    const hit = HEADERS.find(([re]) => re.test(header));
    if (hit) {
      section = fit(hit[1], format);
      continue;
    }
    if (/^(\/\/|#)/.test(line)) continue;
    let lineSection = section;
    const sb = line.match(/^SB:\s*/i);
    if (sb) {
      lineSection = fit("side", format);
      line = line.slice(sb[0].length);
    }
    const m = line.match(/^(\d+)\s*x?\s+(.+)$/i);
    const count = m ? Number(m[1]) : 1;
    const name = (m ? m[2]! : line).trim();
    if (count < 1 || !name) continue;
    const r = resolve(name, lookup);
    if (!r.known) unknown.add(r.name);
    lines.push({ name: r.name, count: Math.min(count, 999), section: lineSection, ...(r.art !== undefined ? { art: r.art } : {}) });
  }
  return { lines, unknown: [...unknown] };
}

export type ExportStyle = "plain" | "cockatrice";

/** One line per card (per art for basic lands), main deck first. Cockatrice lists omit the maybeboard. */
export function exportDeckText(list: DeckList, format: FormatDef, lookup: Lookup, style: ExportStyle): string {
  const order = ["main", ...format.sections.map((s) => s.id).filter((id) => id !== "main")];
  const nameOf = (name: string, art: string | null | undefined) => {
    const c = lookup(name);
    const i = art && c?.basicVersions ? c.basicVersions.findIndex((v) => v.picture === art) : -1;
    const shown = i >= 0 ? `${name} ${artLabel(c!.basicVersions![i]!.pictureFile, i)}` : name;
    return style === "cockatrice" ? `TBLD ${shown}` : shown;
  };
  const blocks: string[] = [];
  for (const id of order) {
    const def = format.sections.find((s) => s.id === id);
    if (!def || (style === "cockatrice" && def.outside)) continue;
    const entries = list.entries
      .map((e, i) => ({ e, i }))
      .filter(({ e }) => e.section === id)
      .sort((a, b) => (a.e.category ?? -1) - (b.e.category ?? -1) || a.e.position - b.e.position || a.i - b.i);
    const merged = new Map<string, number>();
    for (const { e } of entries) {
      const k = nameOf(e.name, e.art);
      merged.set(k, (merged.get(k) ?? 0) + e.count);
    }
    if (!merged.size) continue;
    const prefix = style === "cockatrice" && id !== "main" ? "SB: " : "";
    const body = [...merged].map(([n, c]) => `${prefix}${c} ${n}`);
    blocks.push(style === "plain" && id !== "main" ? [def.label, ...body].join("\n") : body.join("\n"));
  }
  return blocks.join("\n\n") + "\n";
}
