import { autosaveInputSchema } from "@tbld/rules";
import { getDb } from "@/db";
import { addAutosave, listAutosaves } from "@/lib/decks";
import { currentUser } from "@/lib/session";

export async function GET() {
  const me = await currentUser();
  if (!me) return Response.json({ autosaves: [] });
  return Response.json({ autosaves: await listAutosaves(getDb(), me.id) });
}

export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Not signed in." }, { status: 401 });
  const input = autosaveInputSchema.safeParse(await req.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Invalid autosave." }, { status: 400 });
  return Response.json({ id: await addAutosave(getDb(), me.id, input.data) }, { status: 201 });
}
