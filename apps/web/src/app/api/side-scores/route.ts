import { getDb } from "@/db";
import { sideScores } from "@/lib/side-scores";

export const dynamic = "force-dynamic";

/** Each card's sideboard score, for the deckbuilder's "Sideboard Card" sort. */
export async function GET() {
  return Response.json(await sideScores(getDb()), { headers: { "Cache-Control": "no-cache" } });
}
