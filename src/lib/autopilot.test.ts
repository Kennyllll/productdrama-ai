import assert from "node:assert/strict";
import test from "node:test";
import { nextAutoStep, estimateAutopilot, type Autopilot } from "@/lib/autopilot";
import { STORY_CHECK_USD, visualCheckUsd } from "@/lib/short-check-cost";
import { BRAND_REDO, HAND_REDO, RULE1_REDO, type GenJob, type ShortShot, type ShortVideoData } from "@/lib/shorts";

const shot = (id: string, stage: ShortShot["stage"], patch: Partial<ShortShot> = {}): ShortShot =>
  ({
    id,
    hook: undefined,
    endCard: false,
    stage,
    compFile: "comp.png",
    frameJobId: stage === "frame_ready" || stage === "frame_ok" || stage === "video_ready" || stage === "accepted" ? `f-${id}` : null,
    videoJobId: stage === "video_ready" || stage === "accepted" ? `v-${id}` : null,
    genSeconds: 5,
    frameCheck: undefined,
    videoCheck: undefined,
    ...patch,
  }) as ShortShot;

const video = (shots: ShortShot[], music?: ShortVideoData["music"], hasCurrentExport = false) =>
  ({ shots, music, hasCurrentExport }) as ShortVideoData & { hasCurrentExport: boolean };
const ap = (tries: Autopilot["tries"] = {}): Autopilot => ({
  status: "running",
  approvedUsd: 1,
  capUsd: 2,
  startSpent: 0,
  tries,
  notes: [],
  at: "",
});
const job = (shotId: string, status: GenJob["status"]): GenJob =>
  ({ id: "j", shotId, status, kind: "frame" }) as GenJob;
const frameCheck = (s: ShortShot, check: NonNullable<ShortShot["frameCheck"]>) =>
  ({ ...s, frameCheck: { ...check, jobId: s.frameJobId! } });
const videoCheck = (s: ShortShot, check: NonNullable<ShortShot["videoCheck"]>) =>
  ({ ...s, videoCheck: { ...check, jobId: s.videoJobId! } });

test("整条报价含一次剧本检查和剩余镜头的自动看图费用", () => {
  const q = estimateAutopilot(video([shot("a", "draft"), shot("b", "frame_ok"), shot("c", "accepted")]), [], {
    frameUsd: () => 0.1, videoUsd: () => 0.5, musicUsd: 0.1, storyCheckUsd: STORY_CHECK_USD, visualCheckUsd,
  });
  assert.equal(q.items.find((i) => i.label.startsWith("剧本检查"))?.usd, STORY_CHECK_USD);
  assert.equal(q.items.find((i) => i.label.startsWith("自动检查"))?.usd, 0.25);
  assert.equal(q.total, 1.6);
  assert.equal(q.cap, 2.3);
});

test("runs a clean shot through confirmation, frame, video, music and export", () => {
  const draft = shot("a", "draft");
  assert.deepEqual(nextAutoStep(video([draft]), [], ap()), { do: "confirm", shotId: "a" });
  assert.deepEqual(nextAutoStep(video([shot("a", "comp_ok")]), [], ap()), { do: "frame", shotId: "a", reason: "" });
  const readyFrame = frameCheck(shot("a", "frame_ready"), { jobId: "", pass: true, issues: [], at: "" });
  assert.deepEqual(nextAutoStep(video([readyFrame]), [], ap()), { do: "frame_ok", shotId: "a", force: false, note: "" });
  assert.deepEqual(nextAutoStep(video([shot("a", "frame_ok")]), [], ap()), { do: "video", shotId: "a", reason: "" });
  const readyVideo = videoCheck(shot("a", "video_ready"), { jobId: "", pass: true, issues: [], at: "" });
  assert.deepEqual(nextAutoStep(video([readyVideo]), [], ap()), { do: "accept", shotId: "a", force: false, note: "" });
  assert.deepEqual(nextAutoStep(video([shot("a", "accepted")]), [], ap()), { do: "music" });
  const music = { file: "m.mp3", prompt: "", seconds: 5, usd: 0.1, at: "" };
  assert.deepEqual(nextAutoStep(video([shot("a", "accepted")], music), [], ap()), { do: "export" });
  assert.deepEqual(nextAutoStep(video([shot("a", "accepted")], music, true), [], ap()), { do: "done" });
});

test("retries product mismatch twice, then pauses", () => {
  const s = frameCheck(shot("a", "frame_ready"), {
    jobId: "",
    pass: false,
    issues: ["车架不一致", "别家商标：衣服有字样", "拍摄者的手：手掌过大"],
    product: ["车架不一致"],
    at: "",
  });
  const first = nextAutoStep(video([s]), [], ap());
  assert.equal(first.do, "frame");
  if (first.do === "frame") assert.ok(first.reason.startsWith(`${RULE1_REDO}：`));
  const second = nextAutoStep(video([s]), [], ap({ a: { frame: 1, video: 0 } }));
  assert.equal(second.do, "frame");
  const stop = nextAutoStep(video([s]), [], ap({ a: { frame: 2, video: 0 } }));
  assert.deepEqual(stop, { do: "pause", why: "车和实物对不上，重出 2 次还不行，要你看一眼" });
});

test("other-brand logos take precedence over a hand issue", () => {
  const s = frameCheck(shot("a", "frame_ready"), {
    jobId: "",
    pass: false,
    issues: ["别家商标：衣服有字样", "拍摄者的手：手掌过大"],
    at: "",
  });
  const first = nextAutoStep(video([s]), [], ap());
  assert.equal(first.do, "frame");
  if (first.do === "frame") assert.ok(first.reason.startsWith(`${BRAND_REDO}：`));
  const second = nextAutoStep(video([s]), [], ap({ a: { frame: 1, video: 0 } }));
  assert.equal(second.do, "frame");
  if (second.do === "frame") assert.ok(second.reason.startsWith(`${BRAND_REDO}：`));
  assert.deepEqual(nextAutoStep(video([s]), [], ap({ a: { frame: 2, video: 0 } })), {
    do: "pause",
    why: "衣服或鞋上有别家商标，重出 2 次还不行，要你看一眼",
  });
});

test("retries an unnatural filming hand twice, then pauses for review", () => {
  const s = frameCheck(shot("a", "frame_ready"), {
    jobId: "",
    pass: false,
    issues: ["拍摄者的手：前景手过大", "画面底部空地太多"],
    at: "",
  });
  assert.deepEqual(nextAutoStep(video([s]), [], ap()), {
    do: "frame",
    shotId: "a",
    reason: `${HAND_REDO}：拍摄者的手：前景手过大；画面底部空地太多`,
  });
  assert.deepEqual(nextAutoStep(video([s]), [], ap({ a: { frame: 1, video: 0 } })), {
    do: "frame",
    shotId: "a",
    reason: `${HAND_REDO}：拍摄者的手：前景手过大；画面底部空地太多`,
  });
  assert.deepEqual(nextAutoStep(video([s]), [], ap({ a: { frame: 2, video: 0 } })), {
    do: "pause",
    why: "#1 的拍摄者的手首帧重出 2 次还不对（太大或不自然）：要你看一眼",
  });

  const hook = frameCheck(shot("hook", "frame_ready", { hook: { name: "开头" } }), {
    jobId: "",
    pass: false,
    issues: ["拍摄者的手：前景手过大"],
    at: "",
  });
  assert.deepEqual(nextAutoStep(video([hook]), [], ap({ hook: { frame: 2, video: 0 } })), {
    do: "pause",
    why: "开头的拍摄者的手首帧重出 2 次还不对（太大或不自然）：要你看一眼",
  });
});

test("retries another frame issue once, then force-passes with a note", () => {
  const s = frameCheck(shot("a", "frame_ready"), { jobId: "", pass: false, issues: ["背景人物手指异常"], at: "" });
  assert.equal(nextAutoStep(video([s]), [], ap()).do, "frame");
  assert.deepEqual(nextAutoStep(video([s]), [], ap({ a: { frame: 1, video: 0 } })), {
    do: "frame_ok",
    shotId: "a",
    force: true,
    note: "自动通过：背景人物手指异常",
  });
});

test("retries a video issue once, then force-accepts with a note", () => {
  const s = videoCheck(shot("a", "video_ready"), { jobId: "", pass: false, issues: ["第 2 秒起：车轮倒转"], at: "" });
  assert.deepEqual(nextAutoStep(video([s]), [], ap()), { do: "video", shotId: "a", reason: "第 2 秒起：车轮倒转" });
  assert.deepEqual(nextAutoStep(video([s]), [], ap({ a: { frame: 0, video: 1 } })), {
    do: "accept",
    shotId: "a",
    force: true,
    note: "自动采用：第 2 秒起：车轮倒转",
  });
});

test("retries an unnatural filming hand video twice, then pauses for review", () => {
  const s = videoCheck(shot("a", "video_ready"), {
    jobId: "",
    pass: false,
    issues: ["拍摄者的手：第 2 秒手指数量不对（4 根）", "第 2 秒起：车轮倒转"],
    at: "",
  });
  const reason = `${HAND_REDO}：拍摄者的手：第 2 秒手指数量不对（4 根）；第 2 秒起：车轮倒转`;
  assert.deepEqual(nextAutoStep(video([s]), [], ap()), { do: "video", shotId: "a", reason });
  assert.deepEqual(nextAutoStep(video([s]), [], ap({ a: { frame: 0, video: 1 } })), { do: "video", shotId: "a", reason });
  assert.deepEqual(nextAutoStep(video([s]), [], ap({ a: { frame: 0, video: 2 } })), {
    do: "pause",
    why: "#1 的拍摄者的手重出 2 次还不对（手指数或挥手）：要你看一眼",
  });

  const hook = videoCheck(shot("hook", "video_ready", { hook: { name: "开头" } }), {
    jobId: "",
    pass: false,
    issues: ["拍摄者的手：挥手僵硬"],
    at: "",
  });
  assert.deepEqual(nextAutoStep(video([hook]), [], ap({ hook: { frame: 0, video: 2 } })), {
    do: "pause",
    why: "开头的拍摄者的手重出 2 次还不对（手指数或挥手）：要你看一眼",
  });
});

test("waits for a job and for a check tied to the current frame", () => {
  assert.deepEqual(nextAutoStep(video([shot("a", "comp_ok")]), [job("a", "submitted")], ap()), { do: "wait" });
  assert.deepEqual(nextAutoStep(video([shot("a", "frame_ready")]), [], ap()), { do: "wait" });
  const stale = shot("a", "frame_ready", {
    frameCheck: { jobId: "old-frame", pass: true, issues: [], at: "" },
  });
  assert.deepEqual(nextAutoStep(video([stale]), [], ap()), { do: "wait" });
});

test("pauses when a job submission result is unknown", () => {
  assert.equal(nextAutoStep(video([shot("a", "comp_ok")]), [job("a", "unknown")], ap()).do, "pause");
});

test("requires 3D before confirming a draft except in a car-scene hook", () => {
  assert.deepEqual(nextAutoStep(video([shot("a", "draft", { compFile: null })]), [], ap()), {
    do: "pause",
    why: "#1 的 3D 还没摆好：点「开始做」会先自动摆 3D",
  });
  const car = shot("car", "draft", {
    compFile: null,
    hook: { name: "车里自拍", scene: "car" } as ShortShot["hook"],
  });
  assert.deepEqual(nextAutoStep(video([car]), [], ap()), { do: "confirm", shotId: "car" });
  const hook = shot("hook", "draft", { compFile: null, hook: { name: "开头" } });
  assert.deepEqual(nextAutoStep(video([hook]), [], ap()), {
    do: "pause",
    why: "开头的 3D 还没摆好：点「开始做」会先自动摆 3D",
  });
});

test("lets a failed frame check pass without forcing and records a note", () => {
  const s = frameCheck(shot("a", "frame_ready"), { jobId: "", pass: false, failed: true, issues: ["没做成：网络错误"], at: "" });
  assert.deepEqual(nextAutoStep(video([s]), [], ap()), {
    do: "frame_ok",
    shotId: "a",
    force: false,
    note: "#1：看图检查没做成，自动通过了（没做成：网络错误）",
  });
});

test("accepts a failed video check and records a note", () => {
  const s = videoCheck(shot("a", "video_ready"), {
    jobId: "",
    pass: false,
    failed: true,
    issues: ["没做成：检查超时"],
    at: "",
  });
  assert.deepEqual(nextAutoStep(video([s]), [], ap()), {
    do: "accept",
    shotId: "a",
    force: false,
    note: "#1：视频检查没做成，自动采用了（没做成：检查超时）",
  });
});

test("finishes body shots before hooks and skips end cards", () => {
  const hook = shot("hook", "draft", { hook: { name: "开头" } });
  const body = shot("body", "draft");
  const endCard = shot("end", "draft", { endCard: true });
  assert.deepEqual(nextAutoStep(video([hook, endCard, body]), [], ap()), { do: "confirm", shotId: "body" });
  assert.deepEqual(nextAutoStep(video([hook, endCard, shot("body", "accepted")]), [], ap()), {
    do: "confirm",
    shotId: "hook",
  });
});

test("estimates missing frames, videos, music and the rounded-up cap", () => {
  const result = estimateAutopilot(video([
    shot("a", "draft", { hook: { name: "开头" } }),
    shot("b", "frame_ok"),
    shot("c", "accepted"),
  ]), [], {
    frameUsd: () => 0.1,
    videoUsd: () => 0.71,
    musicUsd: 0.04,
  });
  assert.deepEqual(result, {
    items: [
      { label: "开头 出图 $0.10", usd: 0.1 },
      { label: "开头 出视频 $0.71", usd: 0.71 },
      { label: "#2 出视频 $0.71", usd: 0.71 },
      { label: "配乐 $0.04", usd: 0.04 },
    ],
    total: 1.56,
    cap: 2.2,
  });
});
