import { startAiMatch } from "@/lib/play";
import { body, playAction, str } from "@/lib/play-route";

/** Starts an unrated match against Forge's AI. */
export async function POST(req: Request) {
  const b = await body(req);
  return playAction(async (db, me) => ({
    matchId: await startAiMatch(db, me, { deckId: str(b.deckId), aiDeckId: str(b.aiDeckId) || undefined, aiMode: str(b.aiMode), bestOf: Number(b.bestOf) }),
  }));
}
