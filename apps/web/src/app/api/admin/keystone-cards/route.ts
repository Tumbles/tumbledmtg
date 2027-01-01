import { addKeystone, orderKeystone, removeKeystone } from "@/lib/keystone";
import { body, playAction, str } from "@/lib/play-route";
import { PlayError } from "@/lib/play";

/** An admin adds a Keystone Card, removes one, or sets the order. Each call saves at once and returns the new list. */
export async function POST(req: Request) {
  const b = await body(req);
  return playAction(async (db, me) => {
    const action = str(b.action);
    const names = Array.isArray(b.order) ? b.order.filter((n): n is string => typeof n === "string").slice(0, 500) : [];
    const list = action === "add" ? await addKeystone(db, me, str(b.name)) : action === "remove" ? await removeKeystone(db, me, str(b.name)) : action === "order" ? await orderKeystone(db, me, names) : null;
    if (!list) throw new PlayError("Unknown action.", 400);
    return { list };
  });
}
