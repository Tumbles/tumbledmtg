import { findCard } from "./cards";
import { hasLarge, largePictureUrl } from "./large-pictures";

/** The hash in a card picture's URL (/pictures/<sha256>.png), or a bare hash; null when there is none. */
export const pictureSha = (picture: string | null | undefined): string | null => (picture ? /([0-9a-f]{64})(?:\.(?:png|jpg))?$/.exec(picture)?.[1] ?? null : null);

/**
 * The picture (hash) keystone art is drawn from, the one rule for every place it shows: the current version of the card when the card is
 * still in the pool (following a rename through its newest version), and only when it has left the pool the version saved in the deck.
 * Which card is picked, and every other picture of a deck page, is not affected.
 */
export function keystonePicture(name: string, saved?: { picture: string | null; latest?: { name: string } } | null): string | null {
  const now = (saved?.latest && findCard(saved.latest.name)) || findCard(name);
  return now?.picture ?? saved?.picture ?? null;
}

/**
 * Where keystone art is drawn, the one place that decides which picture it comes from: the crop of the card's artwork, taken from
 * the card's large copy when it has one and from the normal picture otherwise. "row" is for rows and lists, "head" for headers.
 * The URL says which source it is (L or S), so a crop cached before a large copy existed is never used for the large one.
 */
export type ArtSize = "row" | "head";
export function artUrl(picture: string | null | undefined, size: ArtSize): string | null {
  const sha = pictureSha(picture);
  return sha ? `/crop/${sha}-${size}-${hasLarge(sha) ? "L" : "S"}.jpg` : null;
}

/** The big picture of a card (card page): its large copy when it has one, else the normal picture given. */
export const bigPicture = (picture: string | null | undefined, normal: string | null): string | null => largePictureUrl(pictureSha(picture)) ?? normal;
