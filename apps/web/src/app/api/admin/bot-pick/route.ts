import { setBotPick } from "@/lib/admin";
import { body, playAction, str } from "@/lib/play-route";

/** An admin adds a deck to TumbleBot's choice list or removes it. */
export async function POST(req: Request) {
  const b = await body(req);
  return playAction((db, me) => setBotPick(db, me, str(b.deck), b.on === true));
}
