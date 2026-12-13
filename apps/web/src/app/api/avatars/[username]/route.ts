import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { user, userAvatar } from "@/db/schema";
import { initialsSvg } from "@/lib/avatars";
import { displayName } from "@/lib/play";

const CACHE = "public, max-age=300";

/** A player's avatar: the uploaded picture, else a redirect to their Discord avatar, else their initials. */
export async function GET(req: Request, { params }: { params: Promise<{ username: string }> }) {
  const username = decodeURIComponent((await params).username).toLowerCase();
  const [u] = await getDb()
    .select({ name: displayName, image: user.image, data: userAvatar.data, type: userAvatar.contentType })
    .from(user)
    .leftJoin(userAvatar, eq(userAvatar.userId, user.id))
    .where(eq(user.username, username))
    .catch(() => []);
  if (u?.data) {
    return new Response(new Uint8Array(u.data), { headers: { "content-type": u.type ?? "image/webp", "cache-control": CACHE, "x-content-type-options": "nosniff" } });
  }
  if (u?.image?.startsWith("https://")) {
    // Discord serves 128px unless asked; ask for 256 so small avatars stay sharp on high-DPI screens
    const location = u.image.startsWith("https://cdn.discordapp.com/avatars/") && !u.image.includes("?") ? `${u.image}?size=256` : u.image;
    return new Response(null, { status: 302, headers: { location, "cache-control": CACHE } });
  }
  return new Response(initialsSvg(u?.name ?? username), {
    headers: { "content-type": "image/svg+xml", "cache-control": CACHE, "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'" },
  });
}
