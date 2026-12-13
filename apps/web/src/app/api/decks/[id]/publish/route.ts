import { getDb } from "@/db";
import { publishDeck } from "@/lib/decks";
import { currentUser } from "@/lib/session";

type Ctx = { params: Promise<{ id: string }> };

/** Publishes the deck's current version as a separate, locked list in the public pool. */
export async function POST(_req: Request, { params }: Ctx) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Sign in to publish decks." }, { status: 401 });
  const r = await publishDeck(getDb(), me.id, (await params).id);
  return r ? Response.json(r) : Response.json({ error: "Deck not found." }, { status: 404 });
}
