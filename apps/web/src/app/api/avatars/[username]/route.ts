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
  // ?s=N: the pixel size wanted (a power of 2, 32 to 256). Browsers downscale an avatar to a 24px icon poorly (an
  // animated GIF most of all), so the picture is resized here or by Discord with proper filtering.
  const want = Number(new URL(req.url).searchParams.get("s"));
  const px = [32, 64, 128, 256].find((n) => n >= want) ?? 256;
  if (u?.data) {
    const sharp = (await import("sharp")).default;
    const data = px < 256 ? await sharp(u.data).resize(px, px).webp({ quality: 90 }).toBuffer() : u.data;
    return new Response(new Uint8Array(data), { headers: { "content-type": u.type ?? "image/webp", "cache-control": CACHE, "x-content-type-options": "nosniff" } });
  }
  if (u?.image?.startsWith("https://")) {
    const location = u.image.startsWith("https://cdn.discordapp.com/") ? `${u.image.split("?")[0]}?size=${px}` : u.image;
    return new Response(null, { status: 302, headers: { location, "cache-control": CACHE } });
  }
  return new Response(initialsSvg(u?.name ?? username), {
    headers: { "content-type": "image/svg+xml", "cache-control": CACHE, "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'" },
  });
}
