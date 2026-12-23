import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import ffmpeg from "ffmpeg-static";
import { assertBudget, compare, comparisonCameraExport, prepareRef, videoActual, videoQuote } from "../../scripts/route-ab-test";
import { arkComparisonBody } from "./ark";
import { cameraExportRevision } from "./camera-greybox";
import { cameraPreset } from "./camera-path";
import type { SetLayout } from "./production-repo";
import { emptyShortData, type ShortShot, type ShortVideo } from "./shorts";

test("A/B motion uses the locked shot's exported trial path, not its saved static path", () => {
  const v: ShortVideo = { ...emptyShortData(), id: "video", projectId: "project", title: "test", updatedAt: "" };
  const layout: SetLayout = { camPos: [0, -3, 1.3], lookAt: [0, 0, 1.1], lens: 26, aspect: 9 / 16, source: "test", move: { kind: "static", amount: 0 } };
  layout.cameraPath = cameraPreset(layout);
  const shot = { id: "shot", stage: "accepted", layout, useSeconds: 4, compFile: "comp.png" } as ShortShot;
  const files = { revision: cameraExportRevision(v, shot), video: "grey.mp4", start: "first.png", end: "last.png" };
  const cameraPath = { ...cameraPreset(layout, { kind: "push", amount: 1 }), feel: 0.7 };
  const trial = { ...shot, cameraGreybox: { ...files, cameraPath } };
  const exported = comparisonCameraExport(v, trial);
  assert.deepEqual(exported.cameraPath, cameraPath);
  assert.match(exported.motion, /push in moderately/);
  assert.match(exported.motion, /noticeable walking handheld/);
  assert.equal(shot.layout?.cameraPath?.keys.length, 1);
  assert.throws(() => comparisonCameraExport(v, { ...shot, cameraGreybox: files }), /缺少带运镜路径的当前灰模/);
  assert.throws(() => comparisonCameraExport(v, { ...trial, useSeconds: 5 }), /缺少带运镜路径的当前灰模/);
});

test("route comparison inputs use exclusive Seedance modes", () => {
  const common = { prompt: "move", first: "first.jpg", ratio: "9:16" } as const;
  const a = arkComparisonBody({ ...common, end: "end.jpg" });
  assert.equal(a.ratio, "adaptive");
  assert.equal(a.omni_reference_task_type, undefined);
  assert.deepEqual(a.content, [
    { type: "text", text: "move" },
    { type: "image_url", image_url: { url: "first.jpg" }, role: "first_frame" },
    { type: "image_url", image_url: { url: "end.jpg" }, role: "last_frame" },
  ]);
  const b = arkComparisonBody({ ...common, referenceVideo: "camera.mp4" });
  assert.equal(b.ratio, "9:16");
  assert.equal(b.omni_reference_task_type, "reference");
  assert.deepEqual(b.content.slice(1), [
    { type: "image_url", image_url: { url: "first.jpg" }, role: "reference_image" },
    { type: "video_url", video_url: { url: "camera.mp4" }, role: "reference_video" },
  ]);
  for (const payload of [a, b]) {
    assert.equal(payload.resolution, "480p");
    assert.equal(payload.duration, 4);
    assert.equal(payload.generate_audio, false);
  }
});

test("reference minimum and posted usage drive the A/B budget", () => {
  assert.equal(videoQuote("A"), videoActual("A", 38_430));
  assert.equal(videoQuote("B"), videoActual("B", 67_253));
  assert.doesNotThrow(() => assertBudget(0, 3 * (0.04 + videoQuote("A") + videoQuote("B"))));
  assert.doesNotThrow(() => assertBudget(1.2, 1.4));
  assert.throws(() => assertBudget(1.21, 1.4), /Budget stop/);
  assert.throws(() => assertBudget(NaN, 0), /Budget stop/);
});

test("reference retimes to 3 seconds at 24 fps and hstack preserves left/right order", async () => {
  assert.ok(ffmpeg);
  const exec = promisify(execFile);
  const dir = await mkdtemp(path.join(os.tmpdir(), "camera-ab-"));
  try {
    const grey = path.join(dir, "grey.mp4");
    const clip = path.join(dir, "clip.mp4");
    const ref = path.join(dir, "ref.mp4");
    const composite = path.join(dir, "compare.mp4");
    for (const [color, seconds, output] of [["black", "5", grey], ["white", "4", clip]]) {
      await exec(ffmpeg, ["-loglevel", "error", "-f", "lavfi", "-i", `color=${color}:s=48x64:r=24:d=${seconds}`, output]);
    }
    await prepareRef(grey, ref, 48, 64);
    const probe = await exec(ffmpeg, ["-hide_banner", "-i", ref, "-f", "null", "-"]);
    assert.match(probe.stderr, /Duration: 00:00:03\.00/);
    assert.match(probe.stderr, /24 fps/);
    await compare(ref, clip, composite, 48, 64);
    const { stdout } = await exec(ffmpeg, ["-loglevel", "error", "-i", composite, "-frames:v", "1", "-pix_fmt", "gray", "-f", "rawvideo", "-"], { encoding: "buffer" });
    assert.equal(stdout.length, 96 * 64);
    assert.ok(stdout[0] < 10);
    assert.ok(stdout[95] > 240);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
