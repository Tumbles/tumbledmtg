import { readFile } from "node:fs/promises";
import { LARGE_DIR } from "@/lib/large-pictures";

const DIR = process.env.PICTURES_DIR ?? "/srv/pictures";

/**
 * A card's artwork alone (the frame cropped away), for keystone art: /crop/<sha256 of the normal picture>-<row|head>-<L|S>.jpg.
 * L crops the card's large copy, S the normal picture; never enlarged past the source. A source never changes under its address, so answers are cached for good.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const m = /^([0-9a-f]{64})-(row|head)-([LS])\.jpg$/.exec((await params).file);
  if (!m) return Response.json({ error: "Not found." }, { status: 404 });
  const [, sha, size, src] = m;
  let input: Buffer;
  try { input = await readFile(src === "L" ? `${LARGE_DIR}/${sha}.jpg` : `${DIR}/${sha}.png`); } catch { return Response.json({ error: "Not found." }, { status: 404 }); }
  const sharp = (await import("sharp")).default;
  const img = sharp(input, { limitInputPixels: 30_000_000 });
  const { width = 0, height = 0 } = await img.metadata();
  if (!width || !height) return Response.json({ error: "Not found." }, { status: 404 });
  // The artwork box of the card frame as shares of the picture (measured on 375x523 cards), a little inside it so no frame shows
  const crop = img.extract({ left: Math.round(width * 0.09), top: Math.round(height * 0.118), width: Math.round(width * 0.82), height: Math.round(height * 0.41) });
  const out = size === "head"
    ? await crop.resize({ width: 960, withoutEnlargement: true }).jpeg({ quality: 93, chromaSubsampling: "4:4:4" }).toBuffer()
    : await crop.resize({ width: 640, withoutEnlargement: true }).jpeg({ quality: src === "L" ? 88 : 78, mozjpeg: true }).toBuffer();
  return new Response(new Uint8Array(out), { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000, immutable" } });
}
