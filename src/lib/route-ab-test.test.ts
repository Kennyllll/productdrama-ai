import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import ffmpeg from "ffmpeg-static";
import { assertBudget, compare, comparisonCameraExport, errorMessage, outstandingBudget, poll, prepareRef, recordedStep, runArgs, runStep, videoActual, videoQuote } from "../../scripts/route-ab-test";
import { ArkError, arkComparisonBody } from "./ark";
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

test("poll retries status check errors with backoff and redacts provider diagnostics", async () => {
  const waits: number[] = [], warnings: string[] = [];
  let now = 0, attempt = 0;
  const clock = { now: () => now, wait: async (ms: number) => { waits.push(ms); now += ms; }, warn: (s: string) => warnings.push(s) };
  const result = await poll(async () => {
    if (++attempt <= 2) throw new ArkError("Service busy; key=private-key; url=https://example.test/?sig=private", 503);
    return { request_id: "task", status: attempt === 3 ? "in_progress" : "completed" };
  }, "task", (e) => errorMessage(e, ["private-key"]), clock);
  assert.equal(result.status, "completed");
  assert.deepEqual(waits, [5000, 10_000, 5000]);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /HTTP 503: Service busy/);
  assert.doesNotMatch(warnings.join(), /private|example\.test/);
  await assert.rejects(poll(async () => ({ request_id: "task", status: "failed" }), "task", undefined, clock), /ended with status failed/);
  assert.equal(waits.length, 3);
  const before = now;
  await assert.rejects(poll(async () => { throw new TypeError("fetch failed"); }, "task", undefined, clock), /timed out/);
  assert.equal(now - before, 20 * 60_000);
  assert.ok(Math.max(...waits) <= 30_000);
});

test("resume reuses a legacy journal, skips downloaded outputs and bills an existing Ark task once", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "camera-resume-"));
  try {
    const shotId = "shot1";
    const end = { shotId, step: "end-image" } as const;
    const a = { shotId, route: "A" } as const;
    const b = { shotId, route: "B" } as const;
    await writeFile(path.join(dir, "run.json"), JSON.stringify({
      projectId: "project", videoId: "video", shotIds: [shotId, "shot2", "shot3"], trackedUsd: 0.04,
      events: [{ ...end, status: "submitting", reservedUsd: 0.04 }, { ...end, requestId: "image", usd: 0.04 },
        { ...a, status: "submitting", reservedUsd: 0.39 }, { ...a, requestId: "task" }],
    }));
    assert.equal((await runArgs(["--resume", dir])).run, false);
    const { run, output, journal } = await runArgs(["--resume", dir, "--yes"]);
    assert.ok(run && journal);
    assert.equal(output, dir);
    assert.deepEqual(journal.shotIds, [shotId, "shot2", "shot3"]);
    const reservations = [{ key: end, usd: 0.04 }, { key: a, usd: 0.40 }, { key: b, usd: 0.41 }];
    assert.equal(outstandingBudget(journal.events, reservations), 0.39 + 0.41);
    const spent = videoActual("A", 38_830);
    const steps: string[] = [];
    const unexpected = () => assert.fail("Must not submit a paid job or check budget to recover it");
    const callbacks: Omit<Parameters<typeof runStep<number>>[0], "key" | "state" | "outputReady"> = {
      reservedUsd: 0.39, checkBudget: unexpected, prepareSubmit: unexpected,
      record: async (event) => {
        journal.events.push(event);
        journal.trackedUsd += "usd" in event ? event.usd ?? 0 : 0;
        steps.push("record");
      },
      poll: async (id) => { steps.push(`poll ${id}`); return 38_830; },
      cost: (tokens) => ({ usd: videoActual("A", tokens), completionTokens: tokens }),
      save: async () => { steps.push("download"); },
    };
    await runStep({ ...callbacks, key: end, state: recordedStep(journal.events, end), outputReady: true });
    await runStep({ ...callbacks, key: a, state: recordedStep(journal.events, a), outputReady: false });
    assert.deepEqual(steps, ["poll task", "record", "download"]);
    assert.equal(journal.trackedUsd, 0.04 + spent);
    assert.equal(outstandingBudget(journal.events, reservations), 0.41);
    await runStep({ ...callbacks, key: a, state: recordedStep(journal.events, a), outputReady: false });
    assert.deepEqual(steps.slice(3), ["poll task", "download"]);
    assert.equal(journal.trackedUsd, 0.04 + spent);
    await assert.rejects(runStep({ ...callbacks, key: b, state: { status: "submitting" }, outputReady: false }), /duplicate charge/);
    await assert.rejects(runStep({ ...callbacks, key: b, state: {}, outputReady: false,
      checkBudget: () => assertBudget(journal.trackedUsd, 2.25) }), /Budget stop/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("new paid request ID is recorded before polling", async () => {
  const events: unknown[] = [];
  await runStep({
    key: { shotId: "shot", step: "end-image" }, state: {}, reservedUsd: 0.04, outputReady: false,
    checkBudget: () => events.push("budget"),
    record: async (event) => { events.push(event); },
    prepareSubmit: async () => async () => { events.push("submit"); return "image"; },
    poll: async (id) => { events.push(`poll ${id}`); return id; },
    cost: () => ({ usd: 0.04 }),
    save: async () => { events.push("download"); },
  });
  const key = { shotId: "shot", step: "end-image" };
  assert.deepEqual(events, ["budget", { ...key, status: "submitting", reservedUsd: 0.04 }, "submit",
    { ...key, requestId: "image" }, "poll image", { ...key, requestId: "image", usd: 0.04 }, "download"]);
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
