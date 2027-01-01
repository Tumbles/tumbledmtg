import { hasLarge, largePictureUrl } from "./large-pictures";

/** The hash in a card picture's URL (/pictures/<sha256>.png), or a bare hash; null when there is none. */
export const pictureSha = (picture: string | null | undefined): string | null => (picture ? /([0-9a-f]{64})(?:\.(?:png|jpg))?$/.exec(picture)?.[1] ?? null : null);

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
