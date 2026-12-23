import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import ffmpeg from "ffmpeg-static";
import { assertBudget, compare, comparisonCameraExport, errorMessage, outstandingBudget, poll, prepareHiggsfieldB, prepareRef, recordedStep, referenceVideoUrl, routeReservations, runArgs, runStep, videoActual, videoQuote, videoSource } from "../../scripts/route-ab-test";
import { ArkError, arkComparisonBody } from "./ark";
import { cameraExportRevision } from "./camera-greybox";
import { cameraPreset } from "./camera-path";
import { estimate } from "./higgsfield";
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

test("posted Ark usage and Higgsfield 480p list prices drive the dry-run estimate", () => {
  assert.equal(videoQuote("A"), videoActual("A", 38_430));
  assert.equal(videoQuote("B"), 0.5548);
  assert.equal(videoQuote("B", "bytedance/seedance-2.0/reference-to-video"), 0.3964);
  assert.throws(() => assertBudget(0, 3 * (0.04 + videoQuote("A") + videoQuote("B"))), /Budget stop/);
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
        { ...a, status: "submitting", reservedUsd: 0.39 }, { ...a, requestId: "task" },
        { ...b, status: "submitting", reservedUsd: 0.41 }],
    }));
    assert.equal((await runArgs(["--resume", dir])).run, false);
    const { run, output, journal, referenceUrls } = await runArgs(["--resume", dir, "--yes",
      "--reference-url", `${shotId}=https://tos.example.test/one.mp4`]);
    assert.ok(run && journal);
    assert.equal(output, dir);
    assert.deepEqual(journal.shotIds, [shotId, "shot2", "shot3"]);
    assert.equal(referenceUrls.get(shotId)?.host, "tos.example.test");
    const selected = await runArgs(["--resume", dir, "--routes", "A", "--yes"]);
    assert.deepEqual(selected.routes, ["A"]);
    assert.equal(selected.retryUnconfirmed, false);
    const aOnly = routeReservations(shotId, selected.routes, 0.04);
    assert.equal(outstandingBudget(journal.events, aOnly), 0.39);
    assert.deepEqual(routeReservations(shotId, ["B"], 0.04).map(({ key }) => key), [b]);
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
    assert.equal(outstandingBudget(journal.events, aOnly), 0);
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

test("route selection defaults to A,B and rejects unsupported or ambiguous values", async () => {
  const ids = ["project", "video", "one", "two", "three"];
  assert.deepEqual((await runArgs(ids)).routes, ["A", "B"]);
  assert.deepEqual((await runArgs([...ids, "--routes", "B"])).routes, ["B"]);
  assert.deepEqual((await runArgs([...ids, "--routes", "A,B"])).routes, ["A", "B"]);
  assert.equal((await runArgs([...ids, "--retry-unconfirmed"])).retryUnconfirmed, true);
  for (const invalid of [["--routes"], ["--routes", "C"], ["--routes", "B,A"], ["--routes", "A", "--routes", "B"]]) {
    await assert.rejects(runArgs([...ids, ...invalid]), /--routes requires/);
  }
});

test("Route B model and subset do not replace the run's shot IDs", async () => {
  const ids = ["project", "video", "one", "two", "three"];
  const model = "bytedance/seedance-2.0/reference-to-video";
  const chosen = await runArgs([...ids, "--routes", "B", "--shots", "three,two", "--b-model", model]);
  assert.deepEqual(chosen.shotIds, ["one", "two", "three"]);
  assert.deepEqual(chosen.bShotIds, ["two", "three"]);
  assert.equal(chosen.bModel, model);
  assert.deepEqual((await runArgs(ids)).bShotIds, ["one", "two", "three"]);
  assert.equal((await runArgs(ids)).bModel, "bytedance/seedance-2.5/reference-to-video");
  await assert.rejects(runArgs([...ids, "--routes", "A", "--shots", "one"]), /only to Route B/);
  await assert.rejects(runArgs([...ids, "--shots", "other"]), /must name shots in the run/);
  await assert.rejects(runArgs([...ids, "--b-model", "bytedance/seedance-2.5/image-to-video"]), /reference-to-video/);
});

test("Higgsfield B quotes the exact uploaded inputs and uses that quote in the budget", async () => {
  const bModel = "bytedance/seedance-2.5/reference-to-video";
  const uploads: string[] = [];
  const upload = async (file: string, mime: string) => {
    uploads.push(`${file} ${mime}`);
    return `https://hf.test/${file}`;
  };
  const quoted = await prepareHiggsfieldB(bModel, "motion", "9:16", "first.jpg", "grey.mp4", undefined, upload, async (model, payload) => {
    assert.equal(model, bModel);
    assert.deepEqual(payload, { prompt: "motion", image_urls: ["https://hf.test/first.jpg"], video_urls: ["https://hf.test/grey.mp4"],
      duration: 4, resolution: "480p", aspect_ratio: "9:16", generate_audio: false });
    return { usd: 0.59 };
  });
  assert.deepEqual(uploads, ["first.jpg image/jpeg", "grey.mp4 video/mp4"]);
  assert.equal(quoted.pricing, "exact-input Higgsfield quote");
  const reserved = outstandingBudget([], routeReservations("shot", ["B"], 0.04, quoted.usd));
  assert.equal(reserved, 0.59);
  assert.throws(() => assertBudget(2.02, reserved), /Budget stop/);
  await assert.rejects(prepareHiggsfieldB("bytedance/seedance-2.0/reference-to-video", "motion", "9:16", "first.jpg", "grey.mp4", undefined, upload, async () => ({ usd: NaN })), /no task submitted/);
});

test("Seedance 2.5 falls back to list pricing on a non-dollar response and keeps the cap", async (t) => {
  const model = "bytedance/seedance-2.5/reference-to-video";
  const url = "https://hf.test/asset?token=not-for-logs";
  const reply = { pricing_description: url, credits: 10, [url]: "private" };
  const fetchMock = t.mock.method(globalThis, "fetch", async (endpoint: string, options: RequestInit) => {
    assert.equal(endpoint, `https://api.higgsfield.ai/estimate/${model}`);
    assert.equal(options.method, "POST");
    assert.deepEqual(JSON.parse(options.body as string).video_urls, [url]);
    return Response.json(reply);
  });
  const shapes: string[] = [], warnings: string[] = [];
  const quoted = await prepareHiggsfieldB(model, "motion", "9:16", "first.jpg", "grey.mp4", undefined, async () => url,
    (endpoint, payload) => estimate(endpoint, payload, { keyId: "test", secret: "test" }, (shape) => shapes.push(shape)),
    (warning) => warnings.push(warning));
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.deepEqual(shapes.map((shape) => JSON.parse(shape)), [{
    type: "object", fields: { pricing_description: "string", credits: "number" }, otherFields: 1,
  }]);
  assert.match(warnings[0], /list pricing.*\$0\.5548.*may differ/);
  assert.equal(quoted.usd, 0.5548);
  assert.match(quoted.pricing, /published Higgsfield list pricing/);
  const key = { shotId: "shot", route: "B" } as const;
  const reserved = outstandingBudget([], routeReservations("shot", ["B"], 0, quoted.usd));
  await assert.rejects(runStep({
    key, state: {}, outputReady: false, reservedUsd: quoted.usd,
    checkBudget: () => assertBudget(2.05, reserved),
    record: async () => assert.fail("must stop before recording submission"),
    prepareSubmit: async () => assert.fail("must not submit"), poll: async () => assert.fail("must not poll"),
    cost: () => ({ usd: quoted.usd }), save: async () => assert.fail("must not download"),
  }), /Budget stop/);
});

test("video journal preserves the submitted provider and model across resume", async () => {
  const key = { shotId: "shot", route: "B" } as const;
  const b25 = "bytedance/seedance-2.5/reference-to-video";
  const b20 = "bytedance/seedance-2.0/reference-to-video";
  const source = videoSource("B", {}, b25);
  type Step = Parameters<typeof runStep<string>>[0];
  const events: Parameters<Step["record"]>[0][] = [];
  const callbacks: Omit<Step, "source" | "state" | "poll"> = {
    key, outputReady: false, reservedUsd: 0.57, checkBudget: () => {},
    reservedPricing: "published Higgsfield list pricing (480p with video input)",
    record: async (event) => { events.push(event); },
    prepareSubmit: async () => async () => "hf-task", cost: () => ({ usd: 0.57 }), save: async () => {},
  };
  await assert.rejects(runStep({ ...callbacks, source, state: {}, poll: async () => { throw new Error("interrupted"); } }), /interrupted/);
  assert.deepEqual(events.at(-1), { ...key, requestId: "hf-task", provider: "higgsfield", model: b25 });
  const state = recordedStep(events, key);
  assert.equal(state.pricing, callbacks.reservedPricing);
  const resumedSource = videoSource("B", state, b20);
  assert.deepEqual(resumedSource, { provider: "higgsfield", model: b25 });
  assert.equal(videoSource("B", { requestId: "legacy-task" }, b20).provider, "ark");
  assert.deepEqual(videoSource("B", { status: "submitting" }, b20), { provider: "higgsfield", model: b20 });
  assert.equal(videoSource("A", {}, b20).provider, "ark");
  assert.equal(outstandingBudget(events, routeReservations("shot", ["B"], 0, videoQuote("B", b20))), 0.57);
  await runStep({ ...callbacks, source: resumedSource, state, prepareSubmit: async () => assert.fail("must not resubmit"),
    poll: async (id) => { assert.equal(id, "hf-task"); return id; } });
  assert.deepEqual(events.at(-1), { ...key, requestId: "hf-task", usd: 0.57, provider: "higgsfield", model: b25 });
});

test("per-shot HTTPS references bypass upload and log only the host", async () => {
  const args = ["project", "video", "one", "two", "three", "--routes", "B"];
  const one = "https://tos.example.test/private/one.mp4?signature=value%3D";
  const two = "https://tos.example.test/private/two.mp4";
  const { referenceUrls } = await runArgs([...args, "--reference-url", `one=${one}`, "--reference-url", `two=${two}`]);
  const logs: string[] = [];
  const noUpload = () => assert.fail("A configured reference must not use fal");
  assert.equal(await referenceVideoUrl(referenceUrls.get("one"), noUpload, (s) => logs.push(s)), one);
  assert.equal(referenceUrls.get("two")?.href, two);
  assert.equal(await referenceVideoUrl(referenceUrls.get("three"), async () => "fal-url", (s) => logs.push(s)), "fal-url");
  assert.deepEqual(logs, ["Route B reference host: tos.example.test"]);
  for (const invalid of ["one=http://tos.example.test/a.mp4", "one=https://user:password@tos.example.test/a.mp4", "one=https://", one]) {
    await assert.rejects(runArgs([...args, "--reference-url", invalid]), /requires SHOT_ID=https/);
  }
  await assert.rejects(runArgs([...args, "--reference-url", `other=${one}`]), /must name a shot/);
  await assert.rejects(runArgs([...args, "--reference-url", `one=${one}`, "--reference-url", `one=${two}`]), /Duplicate/);
});

test("submit 4xx is journaled redacted and retryable; a 5xx still needs explicit confirmation", async () => {
  const key = { shotId: "shot", route: "B" } as const;
  type Step = Parameters<typeof runStep<string>>[0];
  for (const status of [400, 503]) {
    const events: Parameters<Step["record"]>[0][] = [];
    const polled: string[] = [];
    const step = {
      key, outputReady: false, reservedUsd: 0.41, checkBudget: () => {},
      record: async (event: typeof events[number]) => { events.push(event); },
      describe: (e: unknown) => errorMessage(e, ["private-key"]),
      poll: async (id: string) => { polled.push(id); return id; },
      cost: () => ({ usd: 0.4 }), save: async () => {},
    };
    const failure = new ArkError("resource inaccessible: https://example.test/?sig=private; key=private-key", status);
    await assert.rejects(runStep({ ...step, state: {}, prepareSubmit: async () => async () => { throw failure; } }), (e) => e === failure);
    assert.deepEqual(polled, []);
    const state = recordedStep(events, key);
    const retry = { ...step, state, prepareSubmit: async () => async () => "recovered" };
    if (status === 400) {
      assert.deepEqual(events.at(-1), { ...key, status: "rejected", error: "HTTP 400: resource inaccessible: [redacted URL] key=[redacted]" });
      assert.equal(state.status, "rejected");
      await runStep(retry);
    } else {
      assert.equal(events.length, 1);
      assert.equal(state.status, "submitting");
      await assert.rejects(runStep(retry), /--retry-unconfirmed/);
      await runStep({ ...retry, retryUnconfirmed: true });
    }
    assert.deepEqual(polled, ["recovered"]);
    assert.deepEqual(events.at(-1), { ...key, requestId: "recovered", usd: 0.4 });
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
