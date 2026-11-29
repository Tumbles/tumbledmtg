import { PlayError } from "@/lib/play";
import { body, playAction, str } from "@/lib/play-route";
import * as T from "@/lib/tournaments";

type Params = { params: Promise<{ id: string }> };

/** A player's or an organiser's action on a tournament: `{ action, … }`. */
export async function POST(req: Request, { params }: Params) {
  const { id } = await params;
  const b = await body(req);
  return playAction(async (db, me) => {
    switch (str(b.action)) {
      case "register": return T.register(db, me, id, str(b.deckId));
      case "unregister": return T.unregister(db, me, id);
      case "checkIn": return T.checkIn(db, me, id);
      case "vote": return T.voteToStart(db, me, id);
      case "drop": return T.drop(db, me, id);
      case "edit": return T.editTournament(db, me, id, T.tournamentInput(b));
      case "cancel": return T.cancelTournament(db, me, id);
      case "remove": return T.removePlayer(db, me, id, Number(b.playerId));
      case "result": return T.setResult(db, me, id, str(b.matchId), str(b.winnerId), Number(b.winnerGames), Number(b.loserGames));
      case "stars": return T.setStars(db, me, id, Number(b.playerId), b.stars === null || b.stars === "" ? null : Number(b.stars));
      default: throw new PlayError("Unknown action.");
    }
  });
}
