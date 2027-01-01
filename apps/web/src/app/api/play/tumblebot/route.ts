import { cookies } from "next/headers";
import { getDb } from "@/db";
import { createGuest, GUEST_COOKIE, GUEST_COOKIE_SECONDS, guestCookieValue, takeGuestSlot } from "@/lib/guest";
import { activeMatchId, assertNotPaused, PlayError, startTumbleBotGame, usableDeck } from "@/lib/play";
import { PLAY_FORMATS } from "@/lib/play-config";
import { body, str } from "@/lib/play-route";
import { currentPlayerId } from "@/lib/session";

/**
 * Starts a TumbleBot game with one deck. Open to visitors: a signed-out one becomes a guest here, on this press and
 * nowhere else, once the deck is known to be playable. Body: { deckId }.
 */
export async function POST(req: Request) {
  // A JSON body can't be sent from another site's page without its permission
  if (!req.headers.get("content-type")?.startsWith("application/json")) return Response.json({ error: "Bad request." }, { status: 415 });
  const deckId = str((await body(req)).deckId);
  const db = getDb();
  let me = await currentPlayerId();
  try {
    if (!me) {
      assertNotPaused();
      await usableDeck(db, "", deckId, PLAY_FORMATS[0], true);
      // The last address is the one our own proxy saw
      const address = req.headers.get("x-forwarded-for")?.split(",").pop()?.trim() || "unknown";
      if (!takeGuestSlot(address)) throw new PlayError("Too many new visitors from your address. Try again in an hour, or sign in.", 429);
      me = await createGuest(db);
      (await cookies()).set(GUEST_COOKIE, guestCookieValue(me), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: GUEST_COOKIE_SECONDS });
    }
    return Response.json({ matchId: await startTumbleBotGame(db, me, deckId) });
  } catch (e) {
    if (!(e instanceof PlayError)) throw e;
    // Already in a game: say which, so the button can link back to it
    const current = e.status === 409 && me ? await activeMatchId(db, me) : null;
    return Response.json({ error: e.message, ...(current ? { current } : {}) }, { status: e.status });
  }
}
