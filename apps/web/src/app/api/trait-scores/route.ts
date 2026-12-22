import { getDb } from "@/db";
import { traitScores } from "@/lib/traits/server";

export const dynamic = "force-dynamic";

/** What each card adds to each trait, for the deckbuilder's Analysis popup. */
export async function GET() {
  return Response.json(await traitScores(getDb()), { headers: { "Cache-Control": "no-cache" } });
}
