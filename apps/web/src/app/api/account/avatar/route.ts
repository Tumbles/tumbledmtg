import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { user, userAvatar } from "@/db/schema";
import { AvatarError, discordToken, MAX_AVATAR_BYTES, processAvatar, removeAvatar, saveAvatar, syncDiscordAvatar } from "@/lib/avatars";
import { body } from "@/lib/play-route";
import { currentUser } from "@/lib/session";

const unauthorized = () => Response.json({ error: "Sign in first." }, { status: 401 });

async function state(userId: string) {
  const db = getDb();
  const [u] = await db.select({ fromDiscord: user.avatarFromDiscord, image: user.image, uploaded: userAvatar.updatedAt })
    .from(user).leftJoin(userAvatar, eq(userAvatar.userId, user.id)).where(eq(user.id, userId));
  const token = await discordToken(db, userId);
  return { fromDiscord: Boolean(u?.fromDiscord), uploaded: Boolean(u?.uploaded), hasImage: Boolean(u?.image), discordLinked: token !== undefined, version: u?.uploaded?.getTime() ?? 0 };
}

export async function GET() {
  const me = await currentUser();
  if (!me) return unauthorized();
  return Response.json(await state(me.id));
}

/** Upload a picture (multipart field "file"). */
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return unauthorized();
  if (Number(req.headers.get("content-length") ?? 0) > MAX_AVATAR_BYTES + 64 * 1024) {
    return Response.json({ error: "That picture is over 5 MB." }, { status: 413 });
  }
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof Blob)) return Response.json({ error: "Choose a picture." }, { status: 400 });
  try {
    await saveAvatar(getDb(), me.id, await processAvatar(Buffer.from(await file.arrayBuffer())));
  } catch (e) {
    if (e instanceof AvatarError) return Response.json({ error: e.message }, { status: 400 });
    throw e;
  }
  return Response.json(await state(me.id));
}

/** Remove the uploaded picture: the avatar goes back to the Discord one, or initials. */
export async function DELETE() {
  const me = await currentUser();
  if (!me) return unauthorized();
  await removeAvatar(getDb(), me.id);
  return Response.json(await state(me.id));
}

/** `{ fromDiscord }`: the "Update avatar from Discord on each Discord sign-in" setting. Turning it on updates now. */
export async function PATCH(req: Request) {
  const me = await currentUser();
  if (!me) return unauthorized();
  const on = (await body(req)).fromDiscord === true;
  const db = getDb();
  await db.update(user).set({ avatarFromDiscord: on }).where(eq(user.id, me.id));
  const synced = on ? await syncDiscordAvatar(db, me.id, await discordToken(db, me.id)) : true;
  return Response.json({ ...(await state(me.id)), synced });
}
