import { body, playAction } from "@/lib/play-route";
import { createTournament, tournamentInput } from "@/lib/tournaments";

/** An organiser creates a tournament. */
export async function POST(req: Request) {
  const b = await body(req);
  return playAction(async (db, me) => ({ id: await createTournament(db, me, tournamentInput(b)) }));
}
