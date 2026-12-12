import { setBugStatus } from "@/lib/bug-reports";
import { body, playAction, str } from "@/lib/play-route";

/** An admin marks a bug report done or open. */
export async function POST(req: Request) {
  const b = await body(req);
  return playAction((db, me) => setBugStatus(db, me, str(b.id), str(b.status)));
}
