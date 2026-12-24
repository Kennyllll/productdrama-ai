import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import sharp from "sharp";
import { photoResponse } from "./photo-response";
import { photoUrl } from "./photo-size";

test("card URLs retain composition IDs and leave external URLs alone", () => {
  assert.equal(photoUrl("/api/shorts/video?comp=shot", "card"), "/api/shorts/video?comp=shot&photo=card");
  assert.equal(photoUrl("https://example.com/photo.png", "card"), "https://example.com/photo.png");
});

test("photo variants are bounded WebP, cached privately, and opt-in only", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pd-photo-"));
  const file = path.join(dir, "portrait.png");
  const request = (suffix = "", headers?: HeadersInit) => new Request(`http://localhost/photo${suffix}`, { headers });
  try {
    await sharp({ create: { width: 1000, height: 2000, channels: 3, background: "orange" } }).png().toFile(file);
    assert.equal(await photoResponse(request(), file, "image/png"), null);
    assert.equal(await photoResponse(request("?photo=card"), file, "video/mp4"), null);
    const card = await photoResponse(request("?photo=card"), file, "image/png");
    assert.ok(card);
    assert.equal(card.headers.get("Content-Type"), "image/webp");
    assert.equal(card.headers.get("Cache-Control"), "private, max-age=86400");
    const meta = await sharp(Buffer.from(await card.arrayBuffer())).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ["webp", 240, 480]);
    assert.equal((await photoResponse(request("?photo=card", { "If-None-Match": card.headers.get("ETag")! }), file, "image/png"))?.status, 304);
    const detail = await photoResponse(request("?photo=detail"), file, "image/png");
    assert.ok(detail);
    assert.equal((await sharp(Buffer.from(await detail.arrayBuffer())).metadata()).height, 1440);
    assert.equal(await photoResponse(request("?photo=card"), path.join(dir, "missing.png"), "image/png"), null);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
