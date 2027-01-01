import { cookies, headers } from "next/headers";
import { getDb } from "@/db";
import { auth } from "./auth";
import { GUEST_COOKIE, isGuest, readGuestCookie } from "./guest";

/** The signed-in user, or null (also when the database can't be reached). A guest is not signed in. */
export async function currentUser() {
  try {
    return (await auth.api.getSession({ headers: await headers() }))?.user ?? null;
  } catch (e) {
    console.error("session unavailable", e);
    return null;
  }
}

/** The guest this browser plays TumbleBot as, or null. */
export async function currentGuestId(): Promise<string | null> {
  try {
    const id = readGuestCookie((await cookies()).get(GUEST_COOKIE)?.value);
    return id && (await isGuest(getDb(), id)) ? id : null;
  } catch (e) {
    console.error("guest unavailable", e);
    return null;
  }
}

/** Who holds a seat in a game: the signed-in user, otherwise this browser's guest. Only for a player's own game; everything else uses `currentUser`. */
export async function currentPlayerId(): Promise<string | null> {
  return (await currentUser())?.id ?? currentGuestId();
}
