import { concedeMatch } from "@/lib/play";
import { playAction } from "@/lib/play-route";

/** A player concedes a ranked or league match. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return playAction((db, me) => concedeMatch(db, me, id));
}
