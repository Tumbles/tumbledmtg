import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { user, userAvatar } from "@/db/schema";
import { initialsSvg } from "@/lib/avatars";
import { displayName } from "@/lib/play";

const CACHE = "public, max-age=300";

const picture = (data: Buffer) =>
  new Response(new Uint8Array(data), { headers: { "content-type": "image/webp", "cache-control": CACHE, "x-content-type-options": "nosniff" } });

/** Cropped square and shrunk to px with Lanczos, lightly sharpened, as WebP; an animated picture keeps every frame. Kept in memory (at most 1000). */
const shrunk = new Map<string, Buffer>();
async function shrink(input: Buffer, px: number, key?: string): Promise<Buffer> {
  const k = key && `${key}|${px}`;
  const hit = k && shrunk.get(k);
  if (hit) return hit;
  const sharp = (await import("sharp")).default;
  const out = await sharp(input, { animated: true, limitInputPixels: 50_000_000 })
    .resize(px, px, { fit: "cover", kernel: "lanczos3" })
    .sharpen({ sigma: 0.5 })
    .webp({ quality: 92 })
    .toBuffer();
  if (k) {
    if (shrunk.size >= 1000) shrunk.delete(shrunk.keys().next().value!);
    shrunk.set(k, out);
  }
  return out;
}

/** Discord avatars, fetched at full size and kept in memory for 10 minutes (at most 500). */
const discordCache = new Map<string, { at: number; data: Buffer | null }>();
async function discordPicture(url: string): Promise<Buffer | null> {
  const hit = discordCache.get(url);
  if (hit && Date.now() - hit.at < 600_000) return hit.data;
  let data: Buffer | null = null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    if (res.ok) data = Buffer.from(await res.arrayBuffer());
  } catch { /* Discord unreachable: initials */ }
  if (discordCache.size >= 500) discordCache.delete(discordCache.keys().next().value!);
  discordCache.set(url, { at: Date.now(), data });
  return data;
}

/** A player's avatar: the uploaded picture, else their Discord avatar, else their initials. */
export async function GET(req: Request, { params }: { params: Promise<{ username: string }> }) {
  const username = decodeURIComponent((await params).username).toLowerCase();
  const [u] = await getDb()
    .select({ name: displayName, image: user.image, data: userAvatar.data, type: userAvatar.contentType })
    .from(user)
    .leftJoin(userAvatar, eq(userAvatar.userId, user.id))
    .where(eq(user.username, username))
    .catch(() => []);
  // ?s=N: the exact pixel size wanted (16 to 256). Every picture is shrunk here (Lanczos, then a light sharpen) so the
  // browser shows it 1:1 instead of scaling it down itself, which blurs and pixelates small icons.
  const want = Math.round(Number(new URL(req.url).searchParams.get("s")));
  const px = Number.isFinite(want) && want >= 16 ? Math.min(want, 256) : 256;
  if (u?.data) {
    return picture(await shrink(u.data, px));
  }
  if (u?.image?.startsWith("https://cdn.discordapp.com/")) {
    const big = await discordPicture(u.image.split("?")[0] + "?size=512");
    if (big) return picture(await shrink(big, px, u.image).catch(() => big));
  }
  if (u?.image?.startsWith("https://")) {
    return new Response(null, { status: 302, headers: { location: u.image, "cache-control": CACHE } });
  }
  return new Response(initialsSvg(u?.name ?? username), {
    headers: { "content-type": "image/svg+xml", "cache-control": CACHE, "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'" },
  });
}
