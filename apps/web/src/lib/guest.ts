import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { user } from "@/db/schema";

/**
 * Visitors playing TumbleBot without an account. A guest is a `user` row (matches need one) with an address on this domain
 * and no way to sign in: no Better Auth account or session is ever made for it, so `currentUser()` stays null and everything
 * that needs an account refuses it. Only the routes of its own TumbleBot game read the guest cookie.
 */
export const GUEST_DOMAIN = "guest.tumbledmtg.invalid";
export const GUEST_NAME = "Guest";
export const GUEST_COOKIE = "tbld_guest";
export const GUEST_COOKIE_SECONDS = 30 * 86_400;
/** New guests one address can create in an hour. */
export const GUESTS_PER_HOUR = 10;

export const isGuestEmail = (email: string | null | undefined): boolean => Boolean(email?.endsWith(`@${GUEST_DOMAIN}`));

const sign = (id: string, secret: string) => createHmac("sha256", secret).update(`guest:${id}`).digest("base64url");
const secret = () => {
  const s = process.env.BETTER_AUTH_SECRET;
  if (!s) throw new Error("BETTER_AUTH_SECRET is not set");
  return s;
};

export const guestCookieValue = (id: string, key = secret()) => `${id}.${sign(id, key)}`;

/** The guest id a cookie value names, or null when it isn't one the site signed. */
export function readGuestCookie(value: string | undefined, key = secret()): string | null {
  const [id, mac] = (value ?? "").split(".");
  if (!id || !mac) return null;
  const a = Buffer.from(mac), b = Buffer.from(sign(id, key));
  return a.length === b.length && timingSafeEqual(a, b) ? id : null;
}

export async function createGuest(db: Db): Promise<string> {
  const id = `guest_${randomBytes(12).toString("base64url")}`;
  await db.insert(user).values({ id, name: GUEST_NAME, email: `${id.toLowerCase()}@${GUEST_DOMAIN}` });
  return id;
}

/** Whether `id` is still a guest. */
export async function isGuest(db: Db, id: string): Promise<boolean> {
  const [u] = await db.select({ email: user.email }).from(user).where(eq(user.id, id));
  return isGuestEmail(u?.email);
}

// Kept in memory: the site is one process, and a restart only resets the count
const made = new Map<string, number[]>();

/** Takes one of the address's new guests for this hour; false when there is none left. */
export function takeGuestSlot(address: string, now = Date.now()): boolean {
  const recent = (made.get(address) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= GUESTS_PER_HOUR) return false;
  made.set(address, [...recent, now]);
  if (made.size > 10_000) for (const [k, v] of made) if (now - v[v.length - 1]! >= 3_600_000) made.delete(k);
  return true;
}
