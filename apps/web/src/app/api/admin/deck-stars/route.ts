import { setDeckStars } from "@/lib/admin";
import { body, playAction, str } from "@/lib/play-route";

/** An admin sets a deck's stars by hand. */
export async function POST(req: Request) {
  const b = await body(req);
  return playAction((db, me) => setDeckStars(db, me, str(b.deck), Number(b.stars)));
}
