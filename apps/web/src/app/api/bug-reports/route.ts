import { getDb } from "@/db";
import { addBugReport, rateLimited } from "@/lib/bug-reports";
import { PlayError } from "@/lib/play";
import { body } from "@/lib/play-route";
import { currentUser } from "@/lib/session";

/** The game client lives on play.<site domain>, so it may post here from there. */
function corsFor(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  try {
    const o = new URL(origin);
    const site = (process.env.BETTER_AUTH_URL ? new URL(process.env.BETTER_AUTH_URL).hostname : "").replace(/^www\./, "");
    const ok = site && (o.hostname === `play.${site}` || o.hostname === `playtest.${site}`);
    if (ok) return { "access-control-allow-origin": origin, "access-control-allow-headers": "content-type", vary: "origin" };
  } catch { /* no origin */ }
  return {};
}

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: { ...corsFor(req), "access-control-allow-methods": "POST" } });
}

/** Anyone may report a bug; a signed-in site visitor is attached automatically. */
export async function POST(req: Request) {
  const cors = corsFor(req);
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || "unknown";
  if (rateLimited(ip)) return Response.json({ error: "Too many reports; try again later." }, { status: 429, headers: cors });
  const b = await body(req);
  const me = await currentUser();
  const game = b.source === "game";
  try {
    const id = await addBugReport(getDb(), {
      source: game ? "game" : "site",
      message: String(b.message ?? ""),
      userId: me?.id,
      reporter: me ? (me as { displayUsername?: string | null }).displayUsername || me.name : String(b.reporter ?? ""),
      pageUrl: String(b.pageUrl ?? ""),
      matchId: String(b.matchId ?? ""),
      userAgent: req.headers.get("user-agent") ?? "",
      details: String(b.details ?? ""),
    });
    return Response.json({ id }, { status: 201, headers: cors });
  } catch (e) {
    if (e instanceof PlayError) return Response.json({ error: e.message }, { status: e.status, headers: cors });
    throw e;
  }
}
