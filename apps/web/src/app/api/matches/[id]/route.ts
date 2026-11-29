import { cancelMatch } from "@/lib/play";
import { playAction } from "@/lib/play-route";

/** A player cancels a match that hasn't started. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return playAction((db, me) => cancelMatch(db, me, id));
}
