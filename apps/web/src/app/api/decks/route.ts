import { deckInputSchema } from "@tbld/rules";
import { getDb } from "@/db";
import { createDeck, listMyDecksRecent } from "@/lib/decks";
import { currentUser } from "@/lib/session";

const unauthorised = () => Response.json({ error: "Sign in to save decks." }, { status: 401 });

export async function GET() {
  const me = await currentUser();
  if (!me) return unauthorised();
  const decks = await listMyDecksRecent(getDb(), me.id);
  return Response.json({ decks: decks.map(({ entries, ...d }) => d) });
}

export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return unauthorised();
  const input = deckInputSchema.safeParse(await req.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Invalid deck." }, { status: 400 });
  return Response.json({ id: await createDeck(getDb(), me.id, input.data) }, { status: 201 });
}
