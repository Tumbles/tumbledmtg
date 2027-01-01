import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { match } from "@/db/schema";
import { matchClientUrl, siteUrl, watchToken } from "@/lib/game-server";
import { seatOf } from "@/lib/play";
import { spectatable } from "@/lib/play-config";
import { currentPlayerId, currentUser } from "@/lib/session";

/** Sends anyone to the game client to watch a match in progress that can be watched (not ranked or league). A player goes to their seat; anything else to the match page. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const page = `${siteUrl()}/matches/${encodeURIComponent(id)}`;
  const me = await currentUser();
  const seated = await currentPlayerId();
  if (seated && (await seatOf(db, id, seated))) return Response.redirect(`${page}/play`, 303);
  const [m] = await db.select({ status: match.status, source: match.source }).from(match).where(eq(match.id, id));
  if (!m || !spectatable(m.source) || (m.status !== "starting" && m.status !== "playing")) return Response.redirect(page, 303);
  const token = watchToken({ matchId: id, userId: me?.id ?? "guest", name: me?.name ?? "" });
  return Response.redirect(matchClientUrl(id, token), 303);
}
