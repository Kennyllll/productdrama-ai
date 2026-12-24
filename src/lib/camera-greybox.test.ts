import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import sharp from "sharp";
import { assembleCameraFrames } from "./camera-greybox";
import { cameraFrameCount } from "./camera-path";

test("grey-box MP4 has all rendered frames in order", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "camera-export-test-"));
  try {
    const count = cameraFrameCount(0.5);
    for (let i = 0; i < count; i++) {
      const tone = Math.round(i * 250 / (count - 1));
      await sharp({ create: { width: 32, height: 48, channels: 3, background: { r: tone, g: tone, b: tone } } }).png().toFile(path.join(dir, `${i}.png`));
    }
    const video = path.join(dir, "camera.mp4");
    await assembleCameraFrames(dir, video, count);
    const { stdout } = await promisify(execFile)(ffmpegPath!, ["-v", "error", "-i", video, "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"], { encoding: "buffer" });
    assert.equal(stdout.length, count * 32 * 48);
    assert.ok(stdout[0] < 10);
    assert.ok(stdout.at(-1)! > 240);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
