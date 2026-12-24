import fs from "node:fs/promises";
import sharp from "sharp";
import type { PhotoSize } from "./photo-size";

const bounds: Record<PhotoSize, number> = { card: 480, detail: 1440 };
const ready = new Map<string, Buffer>();
const working = new Map<string, Promise<Buffer>>();

export async function photoResponse(req: Request, file: string, mime: string, extra: Record<string, string> = {}): Promise<Response | null> {
  const size = new URL(req.url).searchParams.get("photo");
  if ((size !== "card" && size !== "detail") || !/^image\/(png|jpeg|webp|avif)$/.test(mime)) return null;
  try {
    const stat = await fs.stat(file);
    const tag = `photo-v1-${size}-${stat.size.toString(36)}-${stat.mtimeMs.toString(36)}`;
    const etag = `"${tag}"`;
    const headers = { ...extra, "Content-Type": "image/webp", "Cache-Control": "private, max-age=86400", ETag: etag, "X-Content-Type-Options": "nosniff" };
    if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
    const key = `${file}\n${tag}`;
    let image = ready.get(key);
    if (!image) {
      let pending = working.get(key);
      if (!pending) {
        pending = sharp(file, { limitInputPixels: 40_000_000 }).rotate()
          .resize(bounds[size], bounds[size], { fit: "inside", withoutEnlargement: true })
          .webp({ quality: size === "card" ? 76 : 84 }).toBuffer()
          .then((bytes) => {
            if (bytes.length <= 512 * 1024) {
              if (ready.size >= 64) ready.delete(ready.keys().next().value!);
              ready.set(key, bytes);
            }
            return bytes;
          }).finally(() => working.delete(key));
        working.set(key, pending);
      }
      image = await pending;
    }
    return new Response(new Uint8Array(image), { headers: { ...headers, "Content-Length": String(image.length) } });
  } catch {
    return null;
  }
}
