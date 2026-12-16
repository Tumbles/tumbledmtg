import { deckInputSchema } from "@tbld/rules";
import { getDb } from "@/db";
import { DeckLockedError, deleteDeck, deletePublishedList, getDeck, saveDeck } from "@/lib/decks";
import { currentUser } from "@/lib/session";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => Response.json({ error: "Deck not found." }, { status: 404 });

export async function GET(_req: Request, { params }: Ctx) {
  const me = await currentUser();
  const d = await getDeck(getDb(), (await params).id, me?.id ?? null);
  return d ? Response.json(d) : notFound();
}

export async function PUT(req: Request, { params }: Ctx) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Sign in to save decks." }, { status: 401 });
  const input = deckInputSchema.safeParse(await req.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Invalid deck." }, { status: 400 });
  const r = await saveDeck(getDb(), me.id, (await params).id, input.data);
  return r ? Response.json(r) : notFound();
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const me = await currentUser();
  if (!me) return notFound();
  const id = (await params).id;
  const ok = (await deleteDeck(getDb(), me.id, id)) || (await deletePublishedList(getDb(), me.id, id));
  return ok ? new Response(null, { status: 204 }) : notFound();
}
