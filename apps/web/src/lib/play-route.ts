import { getDb, type Db } from "@/db";
import { PlayError } from "./play";
import { currentUser } from "./session";

/** Runs a play action for the signed-in user; PlayErrors become JSON errors. */
export async function playAction(fn: (db: Db, userId: string) => Promise<unknown>): Promise<Response> {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Sign in to play." }, { status: 401 });
  try {
    return Response.json((await fn(getDb(), me.id)) ?? {});
  } catch (e) {
    if (e instanceof PlayError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
}

export async function body(req: Request): Promise<Record<string, unknown>> {
  const b: unknown = await req.json().catch(() => null);
  return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
}
export const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : "");
