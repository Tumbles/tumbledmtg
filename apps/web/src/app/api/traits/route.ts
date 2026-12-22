import type { Db } from "@/db";
import { PlayError } from "@/lib/play";
import { body, playAction } from "@/lib/play-route";
import { addPick, excludeDeck, isTraitOwner, linkVersions, removePick, saveResult, traitData, unlinkVersions } from "@/lib/traits/server";

const owner = (fn: (db: Db) => Promise<unknown>) =>
  playAction(async (db, me) => {
    if (!(await isTraitOwner(db, me))) throw new PlayError("Not found.", 404);
    return fn(db);
  });

export const GET = () => owner(traitData);

export async function POST(req: Request) {
  const b = await body(req);
  return owner(async (db) => {
    if (b.op === "pick") return addPick(db, b);
    if (b.op === "undo") return removePick(db, b.id);
    if (b.op === "versions") return linkVersions(db, b);
    if (b.op === "unlink") return unlinkVersions(db, b);
    if (b.op === "exclude") return excludeDeck(db, b);
    if (b.op === "result") return saveResult(db, b.result, b.key);
    throw new PlayError("Bad request.");
  });
}
