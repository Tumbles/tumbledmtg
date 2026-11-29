import { joinQueue, leaveQueue } from "@/lib/play";
import { body, playAction, str } from "@/lib/play-route";

export async function POST(req: Request) {
  const b = await body(req);
  return playAction(async (db, me) => ({ matchId: await joinQueue(db, me, str(b.queue), str(b.deckId)) }));
}

export async function DELETE() {
  return playAction((db, me) => leaveQueue(db, me));
}
