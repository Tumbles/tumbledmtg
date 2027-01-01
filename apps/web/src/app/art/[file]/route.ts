import { readFile } from "node:fs/promises";

const DIR = process.env.PICTURES_DIR ?? "/srv/pictures";

/**
 * A card picture's artwork alone (the frame cropped away), small, for the list pages: /art/<sha256 of the card picture>.jpg.
 * `?s=l` gives the large size for headers (never enlarged past the picture itself). A picture never changes under its hash, so the answer is cached for good.
 */
export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  const m = /^([0-9a-f]{64})\.jpg$/.exec((await params).file);
  if (!m) return Response.json({ error: "Not found." }, { status: 404 });
  let input: Buffer;
  try { input = await readFile(`${DIR}/${m[1]}.png`); } catch { return Response.json({ error: "Not found." }, { status: 404 }); }
  const sharp = (await import("sharp")).default;
  const img = sharp(input, { limitInputPixels: 20_000_000 });
  const { width = 0, height = 0 } = await img.metadata();
  if (!width || !height) return Response.json({ error: "Not found." }, { status: 404 });
  // The artwork box of the card frame as shares of the picture (measured on 375x523 cards), a little inside it so no frame shows
  const left = Math.round(width * 0.09), top = Math.round(height * 0.118);
  // The large size is for headers: the crop at the picture's own resolution (never enlarged) and near-lossless, since the stored picture is already a JPEG
  const large = new URL(req.url).searchParams.get("s") === "l";
  const out = await img.extract({ left, top, width: Math.round(width * 0.82), height: Math.round(height * 0.41) }).resize({ width: large ? 960 : 420, withoutEnlargement: true }).jpeg(large ? { quality: 95, chromaSubsampling: "4:4:4" } : { quality: 72, mozjpeg: true }).toBuffer();
  return new Response(new Uint8Array(out), { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000, immutable" } });
}
