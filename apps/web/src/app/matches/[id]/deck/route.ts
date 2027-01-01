import { getDb } from "@/db";
import { getDeck } from "@/lib/decks";
import { getMatch } from "@/lib/play";
import { siteUrl } from "@/lib/game-server";
import { currentPlayerId, currentUser } from "@/lib/session";

/**
 * The deckbuilder with one of a match's decks loaded: ?who=mine or ?who=opponent. The viewer's own deck opens for editing when they
 * may edit it; any other deck, or one they can't edit (published), opens as a copy.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const who = new URL(req.url).searchParams.get("who") === "opponent" ? "opponent" : "mine";
  const base = siteUrl();
  const me = await currentUser();
  const m = await getMatch(getDb(), id).catch(() => null);
  const seated = await currentPlayerId();
  const mineSeat = m?.players.find((p) => p.userId && p.userId === seated);
  const target = m?.players.find((p) => (who === "mine" ? p === mineSeat : p !== mineSeat));
  if (!m || !target?.deckId) return Response.redirect(`${base}/build`, 303);
  const d = await getDeck(getDb(), target.deckId, me?.id ?? null).catch(() => null);
  if (d && me && d.ownerId === me.id && !d.published) return Response.redirect(`${base}/decks/${encodeURIComponent(d.id)}/edit`, 303);
  return Response.redirect(`${base}/build?from=${encodeURIComponent(target.deckId)}`, 303);
}
