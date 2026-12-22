import { getPool } from "@/lib/cards";

/** The whole card pool, for the deckbuilder and client-side search. Revalidated by ETag. */
export function GET(req: Request) {
  const pool = getPool();
  const etag = `"${pool.generatedAt}-${pool.cards.length}-${Object.keys(pool.backCosts).length}"`;
  const headers = { ETag: etag, "Cache-Control": "public, max-age=0, must-revalidate" };
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return Response.json({ schemaVersion: 1, generatedAt: pool.generatedAt, cards: pool.cards, backCosts: pool.backCosts }, { headers });
}
