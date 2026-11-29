import { retireRun, startRun } from "@/lib/leagues";
import { body, playAction, str } from "@/lib/play-route";

/** Starts a league run with a deck and joins the league queue. */
export async function POST(req: Request) {
  const b = await body(req);
  return playAction(async (db, me) => ({ matchId: await startRun(db, me, str(b.deckId)) }));
}

/** Retires the run in progress. */
export async function DELETE() {
  return playAction((db, me) => retireRun(db, me));
}
