import { getDb } from "@/db";
import { cardPictureUrl, findCard } from "@/lib/cards";
import { currentUser } from "@/lib/session";
import { isAdmin } from "@/lib/tournaments";

/** A card's picture URL, for the Keystone Cards page (admins only). */
export async function GET(req: Request) {
  const me = await currentUser();
  if (!(await isAdmin(getDb(), me?.id).catch(() => false))) return Response.json({ error: "Not found." }, { status: 404 });
  const c = findCard(new URL(req.url).searchParams.get("name") ?? "");
  return c ? Response.json({ name: c.name, pic: cardPictureUrl(c.picture) ?? null }) : Response.json({ error: "No such card." }, { status: 404 });
}
