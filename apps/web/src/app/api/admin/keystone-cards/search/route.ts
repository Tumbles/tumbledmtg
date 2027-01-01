import { getDb } from "@/db";
import { cardPictureUrl, getPool } from "@/lib/cards";
import { listKeystone } from "@/lib/keystone";
import { currentUser } from "@/lib/session";
import { isAdmin } from "@/lib/tournaments";

const PAGE = 24;

/** Tier 1 for the Keystone Cards page (admins only): the pool's cards that are above no tier, basic lands left out, nonbasic lands last. */
export async function GET(req: Request) {
  const me = await currentUser();
  const db = getDb();
  if (!(await isAdmin(db, me?.id).catch(() => false))) return Response.json({ error: "Not found." }, { status: 404 });
  const u = new URL(req.url);
  const q = (u.searchParams.get("q") ?? "").trim().toLowerCase();
  const page = Math.max(0, Math.floor(Number(u.searchParams.get("page")) || 0));
  const listed = new Set((await listKeystone(db)).map((e) => e.name));
  const isLand = (t: string) => /\bland\b/i.test(t.split("//")[0]!);
  const all = getPool().cards
    .filter((c) => !(c.supertypes.includes("Basic") && c.types.includes("Land")) && !listed.has(c.name) && (!q || c.name.toLowerCase().includes(q)))
    .sort((a, b) => Number(isLand(a.typeLine)) - Number(isLand(b.typeLine)) || a.name.localeCompare(b.name));
  return Response.json({ total: all.length, page, pageSize: PAGE, cards: all.slice(page * PAGE, page * PAGE + PAGE).map((c) => ({ name: c.name, pic: cardPictureUrl(c.picture) ?? null })) });
}
