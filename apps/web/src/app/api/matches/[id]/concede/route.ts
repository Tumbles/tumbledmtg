import { concedeMatch } from "@/lib/play";
import { ownGameAction } from "@/lib/play-route";

/** A player concedes a ranked or league match. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return ownGameAction((db, me) => concedeMatch(db, me, id));
}
