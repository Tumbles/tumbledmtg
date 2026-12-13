import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { account, user, userAvatar } from "@/db/schema";

/**
 * Player avatars. A player's avatar is, in order: the picture they uploaded (`user_avatar`), else `user.image`
 * (their Discord avatar), else their initials. `/api/avatars/<username>` serves it.
 */

/** The largest upload accepted, before resizing. */
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
/** Uploads are cropped to a square of this many pixels. */
export const AVATAR_SIZE = 256;

/** The avatar's URL on the site, for a player with a username. */
export const avatarPath = (username: string) => `/api/avatars/${encodeURIComponent(username)}`;

export class AvatarError extends Error {}

/** Decodes an uploaded picture (PNG, JPEG, WebP, GIF or AVIF), crops it to a square and re-encodes it as WebP (animated ones stay animated). */
export async function processAvatar(input: Buffer): Promise<Buffer> {
  if (input.length > MAX_AVATAR_BYTES) throw new AvatarError("That picture is over 5 MB.");
  const sharp = (await import("sharp")).default;
  let meta;
  try {
    meta = await sharp(input, { limitInputPixels: 50_000_000 }).metadata();
  } catch {
    throw new AvatarError("That file isn't a picture we can read. Use PNG, JPEG, WebP or GIF.");
  }
  if (!meta.format || !["png", "jpeg", "webp", "gif", "heif"].includes(meta.format)) {
    throw new AvatarError("Use a PNG, JPEG, WebP or GIF picture.");
  }
  try {
    return await sharp(input, { limitInputPixels: 50_000_000, animated: true })
      .rotate()
      .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: "cover", position: "attention" })
      .webp({ quality: 85 })
      .toBuffer();
  } catch {
    throw new AvatarError("That picture couldn't be read.");
  }
}

/** Saves an uploaded avatar; it stops Discord sign-ins from replacing it. */
export async function saveAvatar(db: Db, userId: string, data: Buffer) {
  await db.transaction(async (tx) => {
    await tx.insert(userAvatar).values({ userId, data, contentType: "image/webp", updatedAt: new Date() })
      .onConflictDoUpdate({ target: userAvatar.userId, set: { data, contentType: "image/webp", updatedAt: new Date() } });
    await tx.update(user).set({ avatarFromDiscord: false }).where(eq(user.id, userId));
  });
}

export async function removeAvatar(db: Db, userId: string) {
  await db.delete(userAvatar).where(eq(userAvatar.userId, userId));
}

/** The Discord CDN URL of a Discord user's avatar (their default one when they have none), as Better Auth makes it. */
export function discordAvatarUrl(p: { id: string; avatar: string | null; discriminator?: string }): string {
  if (!p.avatar) {
    const n = !p.discriminator || p.discriminator === "0" ? Number(BigInt(p.id) >> BigInt(22)) % 6 : parseInt(p.discriminator) % 5;
    return `https://cdn.discordapp.com/embed/avatars/${n}.png`;
  }
  return `https://cdn.discordapp.com/avatars/${p.id}/${p.avatar}.${p.avatar.startsWith("a_") ? "gif" : "png"}`;
}

/**
 * After a Discord sign-in or link: when the player has "Update avatar from Discord" on, their avatar becomes their
 * Discord avatar (an uploaded one is dropped). Returns false when Discord couldn't be asked.
 */
export async function syncDiscordAvatar(db: Db, userId: string, accessToken: string | null | undefined): Promise<boolean> {
  if (!accessToken) return false;
  const [u] = await db.select({ on: user.avatarFromDiscord }).from(user).where(eq(user.id, userId));
  if (!u?.on) return true;
  try {
    const res = await fetch("https://discord.com/api/users/@me", { headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(5_000) });
    if (!res.ok) return false;
    const image = discordAvatarUrl((await res.json()) as { id: string; avatar: string | null; discriminator?: string });
    await db.update(user).set({ image }).where(eq(user.id, userId));
    await removeAvatar(db, userId);
    return true;
  } catch (e) {
    console.error("discord avatar not updated", userId, e);
    return false;
  }
}

/** The player's Discord access token, for turning "Update avatar from Discord" back on. */
export async function discordToken(db: Db, userId: string): Promise<string | null | undefined> {
  const rows = await db.select({ token: account.accessToken, provider: account.providerId }).from(account).where(eq(account.userId, userId));
  return rows.find((r) => r.provider === "discord")?.token;
}

/** Initials on a colored circle, for a player with no avatar. */
export function initialsSvg(name: string): string {
  const initials = name.replace(/[^A-Za-z0-9 ]/g, "").split(" ").map((w) => w[0] || "").join("").slice(0, 2).toUpperCase() || "?";
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h},30%,36%)"/><stop offset="1" stop-color="hsl(${h},30%,18%)"/></linearGradient></defs><circle cx="32" cy="32" r="32" fill="url(#g)"/><text x="32" y="33" text-anchor="middle" dominant-baseline="middle" font-family="system-ui,sans-serif" font-size="24" font-weight="700" fill="#e8ecf4">${initials}</text></svg>`;
}
