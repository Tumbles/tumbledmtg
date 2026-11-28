export * from "./schema";

/** Content-addressed, immutable URL of a picture. Shared by the site and the game client. */
export function pictureUrl(base: string, sha256: string | null | undefined): string | null {
  return sha256 ? `${base.replace(/\/$/, "")}/${sha256}.png` : null;
}

export function isPlayableOnline(c: { status: string }): boolean {
  return c.status === "implemented";
}

export function cardSlug(name: string): string {
  return encodeURIComponent(name);
}
