import { joinOpenGame } from "@/lib/play";
import { body, playAction, str } from "@/lib/play-route";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await body(req);
  return playAction(async (db, me) => ({ matchId: await joinOpenGame(db, me, id, { deckId: str(b.deckId), password: str(b.password) || undefined }) }));
}
