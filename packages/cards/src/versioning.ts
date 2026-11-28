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
