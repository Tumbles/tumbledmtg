import { countedEntries, fromList, getFormat, highestArt, validate, type Row } from "@tbld/rules";
import { getDb } from "@/db";
import { cardPictureUrl, findCard, isLandName } from "@/lib/cards";
import { deckArtCard } from "@/lib/deck-art";
import { deckColors } from "@/lib/deck-colors";
import { getDeck, versionInfo, type VersionInfo } from "@/lib/decks";
import { realBack, sectionGroups, type StackGroup } from "../decks/stacks";

const BAR = ["W", "U", "B", "R", "G"] as const;

export interface DeckPreview {
  /** Picture of the card whose art stands for the deck. */
  art: string | null;
  /** Colours of the deck as shares, in WUBRG order. */
  colors: number[];
  /** The main deck's stacks, with the card versions saved in the list. */
  groups: StackGroup[];
}

const month = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/** A deck's art card, colours and main-deck stacks for the tournament page, or null when `viewerId` may not see it. */
export async function loadDeckPreview(deckId: string, viewerId: string | null, keystone: readonly string[] = []): Promise<DeckPreview | null> {
  const db = getDb();
  const d = await getDeck(db, deckId, viewerId).catch(() => null);
  if (!d) return null;
  const format = getFormat(d.format);
  const state = fromList(d.list, d.format);
  const v = validate(format, countedEntries(state), findCard);
  const versions = await versionInfo(db, d.list.entries).catch(() => new Map<number, VersionInfo>());
  const versionOf = new Map(d.list.entries.map((e) => [`${e.section}:${e.name}`, e.cardVersionId]));
  const resolve = (section: string, row: Row, art?: string | null) => {
    const c = findCard(row.name);
    const vid = versionOf.get(`${section}:${row.name}`);
    const old = typeof vid === "number" ? versions.get(vid) : undefined;
    const gone = !c && old;
    const stale = old && !old.current;
    const pic = row.arts ? (art === undefined ? highestArt(row) : art) : gone || stale ? old.picture : c?.picture;
    const note = gone ? `Old card · ${month(old.validFrom)}` : stale ? `Old version · ${month(old.validFrom)}` : undefined;
    return { c, gone, stale, pic, note };
  };
  const main = format.sections.find((s) => s.id === "main");
  const sec = main ? state.sections[main.id] : undefined;
  const groups = main && sec ? sectionGroups(sec, main.label, (row, art) => {
    const r = resolve(main.id, row, art);
    const cur = !row.arts && r.c && !r.gone && !r.stale;
    return { pic: cardPictureUrl(r.pic) ?? null, note: r.note, bad: v.marked.has(row.name), split: cur && r.c!.layout === "split", back: cur ? realBack(r.c!) : null };
  }) : [];
  const card = deckArtCard(groups, isLandName, keystone);
  const colors = deckColors(d.list.entries, (n) => (isLandName(n) ? [] : findCard(n)?.colors));
  return { art: card?.pic ?? null, colors, groups };
}

export const colorLabel = (shares: number[]) => (shares.some((x) => x > 0) ? BAR.filter((_, i) => shares[i]! > 0).join("") : "Colourless");
export { BAR as BAR_COLORS };
