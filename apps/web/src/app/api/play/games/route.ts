import { createOpenGame } from "@/lib/play";
import { body, playAction, str } from "@/lib/play-route";

export async function POST(req: Request) {
  const b = await body(req);
  return playAction(async (db, me) => ({
    id: await createOpenGame(db, me, {
      format: str(b.format), bestOf: Number(b.bestOf), clock: str(b.clock), deckId: str(b.deckId),
      password: str(b.password) || undefined, invite: str(b.invite) || undefined,
    }),
  }));
}
