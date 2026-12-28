import { createHash } from "node:crypto";
import type { SiteCard } from "./schema";

/** The fields whose change creates a new card version (plus the picture). */
export function gameFields(c: SiteCard) {
  return {
    cost: c.cost,
    manaValue: c.manaValue,
    colors: c.colors,
    typeLine: c.typeLine,
    power: c.power,
    toughness: c.toughness,
    text: c.text,
    layout: c.layout,
    backFace: c.backFace && {
      name: c.backFace.name,
      cost: c.backFace.cost,
      typeLine: c.backFace.typeLine,
      power: c.backFace.power,
      toughness: c.backFace.toughness,
      text: c.backFace.text,
    },
  };
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export function gameHash(c: SiteCard): string {
  return sha(stable(gameFields(c)));
}

/** Identifies the card's picture(s); front and back for double-faced cards. */
export function pictureSignature(c: SiteCard): string {
  return `${c.picture ?? ""}|${c.backFace?.picture ?? ""}`;
}

export type VersionDecision = "new-card" | "new-version" | "unchanged";

export function decideVersion(
  latest: { gameHash: string; pictureSignature: string } | undefined,
  next: SiteCard,
): VersionDecision {
  if (!latest) return "new-card";
  return latest.gameHash === gameHash(next) && latest.pictureSignature === pictureSignature(next)
    ? "unchanged"
    : "new-version";
}

const normText = (t: string) =>
  t
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .toLowerCase()
    // Wording-only rules updates: old and new templating compare equal.
    .replace(/\b(?:enters|comes into) (?:play|the battlefield)\b|\bcomes into play\b/g, "enters")
    .replace(/\b(?:leaves|leave) (?:play|the battlefield)\b/g, "leaves")
    .replace(/\bis put into a graveyard from (?:play|the battlefield)\b/g, "dies")
    .replace(/\bare put into a graveyard from (?:play|the battlefield)\b/g, "die")
    .replace(/\b(?:into|onto) (?:play|the battlefield)\b/g, "onto the battlefield")
    .replace(/\bin play\b/g, "on the battlefield")
    .replace(/\bconverted mana cost\b/g, "mana value")
    .replace(/\bhis or her\b/g, "their")
    .replace(/\bhim or her\b/g, "them")
    .replace(/\bhe or she\b/g, "they")
    .replace(/\bcreature (tokens?)\b/g, "$1")
    .replace(/\bto cast\b/g, " ")
    .replace(/\belected\b/g, "chosen")
    .replace(/['\u2018\u2019]/g, "")
    .replace(/(^|\s)[-*\u2013\u2014\u2022]+(?=\s|$)/g, " ")
    // "Escape-W" is "Escape\u2014W"; the minus in "-1/-1" follows a space or a slash.
    .replace(/(?<=\p{L})-(?=[\p{L}\p{N}{])|(?<=\p{N})-(?=[\p{L}{])/gu, " ")
    .replace(/[^\p{L}\p{N}+\-/*{}]+/gu, " ")
    .trim();

const backFields = ({ backFace: b }: SiteCard) =>
  b && {
    cost: b.cost,
    typeLine: b.typeLine.toLowerCase().replace(/\s+/g, " ").trim(),
    power: b.power,
    toughness: b.toughness,
    text: normText(b.text),
  };

/** functionalKey of the back alone; "" for a card without one. */
export const backKey = (c: SiteCard): string => (c.backFace ? stable(backFields(c)) : "");

/** Like gameHash, but ignores reminder text in brackets or parentheses, case, spacing and punctuation. */
export function functionalKey(c: SiteCard): string {
  const f = gameFields(c);
  return stable({
    cost: f.cost,
    typeLine: f.typeLine.toLowerCase().replace(/\s+/g, " ").trim(),
    power: f.power,
    toughness: f.toughness,
    text: normText(f.text),
    layout: f.layout,
    backFace: backFields(c),
  });
}
