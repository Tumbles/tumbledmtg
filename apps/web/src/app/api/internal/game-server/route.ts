import { getDb } from "@/db";
import { hasSecret } from "@/lib/game-server";
import { applyEvent, PlayError, type GameServerEvent } from "@/lib/play";

/** Events from the game server (docs/game-server-api.md). */
export async function POST(req: Request) {
  if (!hasSecret(req)) return Response.json({ error: "Bad secret." }, { status: 401 });
  const e = (await req.json().catch(() => null)) as GameServerEvent | null;
  if (!e || typeof e.matchId !== "string") return Response.json({ error: "Bad event." }, { status: 400 });
  try {
    return (await applyEvent(getDb(), e)) ? Response.json({}) : Response.json({ error: "Unknown match." }, { status: 404 });
  } catch (err) {
    if (err instanceof PlayError) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
