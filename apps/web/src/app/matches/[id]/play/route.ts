import { getDb } from "@/db";
import { matchClientUrl, seatToken, siteUrl } from "@/lib/game-server";
import { seatOf } from "@/lib/play";
import { currentUser } from "@/lib/session";

/** Sends a player to the game client with a fresh seat token. Anyone else goes to the match page. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await currentUser();
  const page = `${siteUrl()}/matches/${encodeURIComponent(id)}`;
  if (!me) return Response.redirect(`${siteUrl()}/sign-in?next=${encodeURIComponent(`/matches/${id}`)}`, 303);
  const seat = await seatOf(getDb(), id, me.id);
  if (!seat) return Response.redirect(page, 303);
  return Response.redirect(matchClientUrl(id, seatToken({ matchId: id, seat: seat.seat, userId: me.id, name: seat.name })), 303);
}
