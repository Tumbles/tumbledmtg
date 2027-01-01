import { readdirSync } from "node:fs";

/**
 * Large copies of card pictures (750x1046 and the like) live next to the normal ones, in their own folder, each named by the
 * sha256 of the normal picture it belongs to (so a large copy can only ever show for that exact card version).
 * Only a few cards have one; everything else keeps the normal picture.
 */
export const LARGE_DIR = process.env.PICTURES_LARGE_DIR ?? "/srv/pictures-large";
const LARGE_BASE = process.env.PICTURE_LARGE_BASE_URL ?? "/pictures-large";

let cache: { at: number; set: Set<string> } | null = null;

/** The hashes that have a large copy; the folder is read again once a minute, so a newly uploaded copy shows up without a restart. */
function largeSet(): Set<string> {
  const now = Date.now();
  if (cache && now - cache.at < 60_000) return cache.set;
  let set = new Set<string>();
  try { set = new Set(readdirSync(LARGE_DIR).flatMap((f) => (/^[0-9a-f]{64}\.jpg$/.test(f) ? [f.slice(0, 64)] : []))); } catch { /* no folder: no large copies */ }
  cache = { at: now, set };
  return set;
}

export const hasLarge = (sha: string): boolean => largeSet().has(sha);

/** URL of the large copy of the picture with this hash, or null when there is none. */
export function largePictureUrl(sha: string | null | undefined): string | null {
  return sha && hasLarge(sha) ? `${LARGE_BASE.replace(/\/$/, "")}/${sha}.jpg` : null;
}
