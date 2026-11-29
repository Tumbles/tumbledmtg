import { getDb } from "@/db";
import { getAutosave } from "@/lib/decks";
import { currentUser } from "@/lib/session";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  const id = Number((await params).id);
  const a = me && Number.isInteger(id) ? await getAutosave(getDb(), me.id, id) : null;
  return a ? Response.json(a) : Response.json({ error: "Autosave not found." }, { status: 404 });
}
