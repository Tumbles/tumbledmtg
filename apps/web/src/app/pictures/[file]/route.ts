import { readFile } from "node:fs/promises";
import path from "node:path";

/** Dev only: serves what `cards:import` copied to PICTURES_DIR. Production uses object storage behind a CDN. */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  if (!/^[0-9a-f]{64}\.png$/.test(file)) return new Response("Not found", { status: 404 });
  try {
    const body = await readFile(path.join(/*turbopackIgnore: true*/ process.env.PICTURES_DIR ?? "./pictures", file));
    // Files are named <sha256>.png whatever their format; the pool's pictures are JPEGs
    const jpeg = body[0] === 0xff && body[1] === 0xd8;
    return new Response(body, { headers: { "Content-Type": jpeg ? "image/jpeg" : "image/png", "Cache-Control": "public, max-age=31536000, immutable" } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
