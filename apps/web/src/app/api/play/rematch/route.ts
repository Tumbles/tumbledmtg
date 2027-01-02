import { rematchBot, rematchCancel, rematchInfo, rematchPick, rematchState } from "@/lib/play";
import { body, ownGameAction, str } from "@/lib/play-route";

const matchOf = (req: Request) => new URL(req.url).searchParams.get("matchId") ?? "";

/** Where a person's rematch stands (choose a deck, waiting for the other player, or started). */
export async function GET(req: Request) {
  return ownGameAction((db, me) => rematchState(db, me, matchOf(req)));
}

/**
 * Plays a match again. Against TumbleBot it starts at once with the same decks; against a person the body's deckId is this
 * player's pick, and the match starts once both have picked. Body: { matchId, deckId? }.
 */
export async function POST(req: Request) {
  if (!req.headers.get("content-type")?.startsWith("application/json")) return Response.json({ error: "Bad request." }, { status: 415 });
  const b = await body(req);
  const matchId = str(b.matchId);
  return ownGameAction(async (db, me) => {
    const info = await rematchInfo(db, me, matchId);
    if (info.kind === "bot") return { matchId: await rematchBot(db, me, matchId) };
    const started = await rematchPick(db, me, matchId, str(b.deckId));
    return started ? { matchId: started } : { waiting: true };
  });
}

/** A player takes back their deck pick. */
export async function DELETE(req: Request) {
  return ownGameAction(async (db, me) => { await rematchCancel(db, me, matchOf(req)); });
}
