/** Without reminder text, and with old rules templating put in the current words. */
const modern = (t: string) =>
  t
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    // Wording-only rules updates: old and new templating compare equal.
    .replace(/\b(?:enters|comes into) (?:play|the battlefield)\b|\bcomes into play\b/gi, "enters")
    .replace(/\b(?:leaves|leave) (?:play|the battlefield)\b/gi, "leaves")
    .replace(/\bis put into a graveyard from (?:play|the battlefield)\b/gi, "dies")
    .replace(/\bare put into a graveyard from (?:play|the battlefield)\b/gi, "die")
    .replace(/\b(?:into|onto) (?:play|the battlefield)\b/gi, "onto the battlefield")
    .replace(/\bin play\b/gi, "on the battlefield")
    .replace(/\bconverted mana cost\b/gi, "mana value")
    .replace(/\bhis or her\b/gi, "their")
    .replace(/\bhim or her\b/gi, "them")
    .replace(/\bhe or she\b/gi, "they")
    .replace(/\bcreature (tokens?)\b/gi, "$1")
    .replace(/\bto cast\b/gi, " ")
    .replace(/\belected\b/gi, "chosen");

export const normText = (t: string) =>
  modern(t)
    .toLowerCase()
    .replace(/['\u2018\u2019]/g, "")
    .replace(/(^|\s)[-*\u2013\u2014\u2022]+(?=\s|$)/g, " ")
    // "Escape-W" is "Escape\u2014W"; the minus in "-1/-1" follows a space or a slash.
    .replace(/(?<=\p{L})-(?=[\p{L}\p{N}{])|(?<=\p{N})-(?=[\p{L}{])/gu, " ")
    .replace(/[^\p{L}\p{N}+\-/*{}]+/gu, " ")
    .trim();

export interface Rules {
  cost: string;
  typeLine: string;
  power: string | null;
  toughness: string | null;
  text: string;
  back: Rules | null;
}

/** Part of a text: unchanged, only in the old version or only in the new one. */
export interface Piece {
  kind: "same" | "old" | "new";
  text: string;
}

export interface Change {
  /** "Power", "Back text" and so on. */
  label: string;
  /** For a value: before and after, "" when there was none. */
  from?: string;
  to?: string;
  /** For rules text. */
  pieces?: Piece[];
}

/** Unchanged words kept on each side of a change. */
const CONTEXT = 4;
/** Fewer unchanged words than this between two changes are shown as part of the change. */
const JOIN = 3;

function textPieces(before: string, after: string): Piece[] {
  const words = (t: string) => modern(t).split(/\s+/).map((w) => ({ w, key: normText(w) })).filter((x) => x.key);
  const [a, b] = [words(before), words(after)];
  // Longest common run of words, from the end.
  const best = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) best[i]![j] = a[i]!.key === b[j]!.key ? best[i + 1]![j + 1]! + 1 : Math.max(best[i + 1]![j]!, best[i]![j + 1]!);
  type Part = { same: boolean; old: string[]; new: string[] };
  const parts: Part[] = [];
  const part = (same: boolean) => {
    if (parts.at(-1)?.same !== same) parts.push({ same, old: [], new: [] });
    return parts.at(-1)!;
  };
  for (let i = 0, j = 0; i < a.length || j < b.length; ) {
    if (i < a.length && j < b.length && a[i]!.key === b[j]!.key) {
      const p = part(true);
      p.old.push(a[i++]!.w);
      p.new.push(b[j++]!.w);
    } else if (j >= b.length || (i < a.length && best[i + 1]![j]! >= best[i]![j + 1]!)) part(false).old.push(a[i++]!.w);
    else part(false).new.push(b[j++]!.w);
  }
  const merged: Part[] = [];
  parts.forEach((p, n) => {
    const last = merged.at(-1);
    const between = p.same && p.new.length < JOIN && n > 0 && n < parts.length - 1;
    if (last && !last.same && (between || !p.same)) {
      last.old.push(...p.old);
      last.new.push(...p.new);
    } else merged.push({ ...p, old: [...p.old], new: [...p.new] });
  });
  return merged.flatMap((p, n): Piece[] => {
    if (!p.same) return [{ kind: "old" as const, text: p.old.join(" ") }, { kind: "new" as const, text: p.new.join(" ") }].filter((x) => x.text);
    const [first, last] = [n === 0, n === merged.length - 1];
    const w = p.new;
    if (first && last) return [];
    const keep = (first ? 0 : CONTEXT) + (last ? 0 : CONTEXT);
    if (w.length <= keep) return [{ kind: "same", text: w.join(" ") }];
    return [{ kind: "same", text: [...(first ? [] : w.slice(0, CONTEXT)), "\u2026", ...(last ? [] : w.slice(-CONTEXT))].join(" ") }];
  });
}

const tidy = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();

/** What differs between two versions of a card, leaving out what functionalKey ignores. */
export function changes(a: Rules, b: Rules): Change[] {
  const out: Change[] = [];
  const value = (label: string, from: string | null, to: string | null) => {
    if ((from ?? "") !== (to ?? "")) out.push({ label, from: from ?? "", to: to ?? "" });
  };
  value("Cost", a.cost, b.cost);
  if (tidy(a.typeLine) !== tidy(b.typeLine)) value("Type", a.typeLine, b.typeLine);
  value("Power", a.power, b.power);
  value("Toughness", a.toughness, b.toughness);
  if (normText(a.text) !== normText(b.text)) out.push({ label: "Text", pieces: textPieces(a.text, b.text) });
  if (a.back && b.back) out.push(...changes(a.back, b.back).map((c) => ({ ...c, label: `Back ${c.label.toLowerCase()}` })));
  else if (a.back || b.back) value("Back", a.back ? "yes" : "none", b.back ? "yes" : "none");
  return out;
}
