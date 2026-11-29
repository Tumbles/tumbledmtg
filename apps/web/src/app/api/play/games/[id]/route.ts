import { closeOpenGame } from "@/lib/play";
import { playAction } from "@/lib/play-route";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return playAction((db, me) => closeOpenGame(db, me, id));
}
