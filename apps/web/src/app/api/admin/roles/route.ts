import { body, playAction, str } from "@/lib/play-route";
import { setUserRole } from "@/lib/tournaments";

/** An admin gives a player the organiser or admin role, or takes it away (`role: ""`). */
export async function POST(req: Request) {
  const b = await body(req);
  return playAction(async (db, me) => { await setUserRole(db, me, str(b.username), str(b.role)); });
}
