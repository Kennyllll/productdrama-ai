import { test } from "node:test";
import assert from "node:assert/strict";
import { shortConceptPrompt } from "@/lib/ai/short-prompts";
import { BRAND_REDO, HAND_REDO, findTemplate, shortTemplateDisplay } from "@/lib/shorts";
import { approvedPriceMatches, STORY_CHECK_USD, visualCheckUsd } from "@/lib/short-check-cost";
import { defaultBudget, finalSeconds, hookBudget, quoteJob, shotCuts, waitingFor, type GenJob, type ShortShot, type ShortVideoData } from "./shorts";

const shot = (id: string, p: Partial<ShortShot> = {}): ShortShot => ({
  id,
  beat: id,
  useSeconds: 3,
  trimStart: 0,
  genSeconds: 4,
  description: "d",
  camera: "",
  caption: "",
  productNote: "",
  compositeNote: "",
  framePrompt: "x".repeat(30),
  motionPrompt: "",
  stage: "draft",
  layout: null,
  compFile: null,
  frameJobId: null,
  videoJobId: null,
  checkNote: "",
  ...p,
});

const video = (shots: ShortShot[]): ShortVideoData => ({
  templateId: "pov-gift",
  brief: "",
  concepts: [],
  conceptId: null,
  shots,
  room: "living",
  resolution: "720p",
  budgetUsd: null,
});

test("生成审批把生成前和生成后的检查计入总报价与预算", () => {
  const s = shot("a", { stage: "comp_ok" });
  const v = { ...video([s]), budgetUsd: 0.25 };
  const q = quoteJob({ kind: "frame", shot: s, video: v, jobs: [], paramsHash: "hash", unitUsd: 0.1, seconds: 0, reason: "", overLimit: false, storyCheckUsd: STORY_CHECK_USD, visualCheckUsd: visualCheckUsd("frame") });
  assert.equal(q.costUsd, 0.1);
  assert.equal(q.approvalUsd, 0.4);
  assert.equal(q.remainingAfter, -0.15);
  assert.match(q.blocked.join(""), /超出本条视频预算/);
  assert.equal(approvedPriceMatches(q.costUsd, q.approvalUsd), false);
  assert.equal(approvedPriceMatches(NaN, q.approvalUsd), false);
  assert.equal(approvedPriceMatches(q.approvalUsd, 0.4), true);
});

const job = (shotId: string, usd: number): GenJob => ({
  id: `j-${shotId}-${usd}`,
  videoId: "v",
  shotId,
  kind: "video",
  model: "m",
  paramsHash: "h",
  seconds: 4,
  estUsd: usd,
  actualUsd: usd,
  status: "completed",
  requestId: null,
  reason: "",
  isTest: false,
  hasOutput: true,
  error: null,
  createdAt: "",
});

test("历史检查收费算进余额，不当作生成次数", () => {
  const s = shot("a", { stage: "comp_ok" });
  const q = quoteJob({ kind: "frame", shot: s, video: { ...video([s]), budgetUsd: 0.70 }, jobs: [job("a", 0.47)], paramsHash: "next", unitUsd: 0.10, seconds: 0, reason: "", overLimit: false, checkSpend: { total: 0.15, byShot: { a: 0.09 } } });
  assert.equal(q.shotSpent, 0.56);
  assert.equal(q.videoSpent, 0.62);
  assert.equal(q.attempt, 1);
  assert.match(q.blocked.join(""), /超出本条视频预算/);
});

test("开头不参与正文顺序锁，正文只等正文", () => {
  const v = video([shot("h1", { hook: { name: "原版" } }), shot("h2", { hook: { name: "价格" } }), shot("b1"), shot("b2")]);
  assert.equal(waitingFor(v, "h2"), 0);
  assert.equal(waitingFor(v, "b1"), 0);
  assert.equal(waitingFor(v, "b2"), 3);
});

test("成片秒数 = 正文 + 一个开头", () => {
  const v = video([shot("h1", { hook: { name: "a" }, useSeconds: 3, speed: 1 }), shot("h2", { hook: { name: "b" }, useSeconds: 4, speed: 1 }), shot("b1", { useSeconds: 5, speed: 1 })]);
  assert.equal(finalSeconds(v), 8);
});

test("检查自动剪短一镜，默认预算不跟着减", () => {
  const v = video([shot("b1", { genSeconds: 6, useSeconds: 5, speed: 1 }), shot("b2", { genSeconds: 6, useSeconds: 2, speed: 1 })]);
  assert.equal(finalSeconds(v), 7);
  assert.equal(defaultBudget(v), 6);
});

test("一段视频按剪辑点剪成 2 个镜头", () => {
  assert.deepEqual(shotCuts(shot("a", { useSeconds: 3, trimStart: 0.5, hook: { name: "a", cut: 1.5, zoomB: 1.35 } })), [
    { start: 0.5, len: 1.5, zoom: 1 },
    { start: 2, len: 1.5, zoom: 1.35 },
  ]);
  assert.equal(shotCuts(shot("b", { hook: { name: "b" } })).length, 1);
  assert.equal(shotCuts(shot("c", { useSeconds: 3, hook: { name: "c", cut: 2.9 } })).length, 1);
});

test("额外开头单独预算，不占正文预算；超了要勾超限", () => {
  const extra = shot("h2", { hook: { name: "价格" }, stage: "frame_ok", frameJobId: "f" });
  const v = video([shot("h1", { hook: { name: "原版" } }), extra, shot("b1")]);
  const jobs = [job("b1", 1.4)];
  const base = { kind: "video" as const, shot: extra, video: { ...v, budgetUsd: 1.5 }, paramsHash: "new", unitUsd: 0.2647, seconds: 4, reason: "", overLimit: false };
  const q = quoteJob({ ...base, jobs });
  assert.equal(q.budget, hookBudget(extra));
  assert.equal(q.blocked.length, 0, q.blocked.join("|"));
  const over = quoteJob({ ...base, jobs: [...jobs, { ...job("h2", 1.5), kind: "frame", paramsHash: "old" }] });
  assert.ok(over.needsOverLimit);
  assert.ok(over.blocked.some((b) => b.includes("这个开头的预算")));
  assert.ok(!quoteJob({ ...base, jobs: [...jobs, { ...job("h2", 1.5), kind: "frame", paramsHash: "old" }], overLimit: true }).blocked.some((b) => b.includes("预算")));
});

test("上次自动剪短的镜头重出视频：按剪短前的秒数算浪费", () => {
  const b1 = shot("b1", { genSeconds: 6, useSeconds: 2, stage: "frame_ok", frameJobId: "f", videoCheck: { jobId: "v", pass: true, issues: [], at: "", before: { useSeconds: 6, trimStart: 0 } } });
  const q = quoteJob({ kind: "video", shot: b1, video: video([b1]), jobs: [], paramsHash: "new", unitUsd: 0.1177, seconds: 6, reason: "", overLimit: false });
  assert.ok(!q.warnings.some((w) => w.includes("浪费")), q.warnings.join("|"));
});

test("每秒成本超上限：给管理员放行框，不让新手卡死", () => {
  const b1 = shot("b1", { useSeconds: 2, stage: "frame_ok", frameJobId: "f" });
  const v = { ...video([b1]), budgetUsd: 50 };
  const base = { kind: "video" as const, shot: b1, video: v, jobs: [job("b1", 0.9)], paramsHash: "new", unitUsd: 0.2647, seconds: 4, reason: "", overLimit: false };
  const q = quoteJob(base);
  assert.ok(q.blocked.some((b) => b.includes("每秒成本")), q.blocked.join("|"));
  assert.ok(q.needsOverLimit);
  assert.ok(!quoteJob({ ...base, overLimit: true }).blocked.some((b) => b.includes("每秒成本")));
});

test("出创意：已选的家庭和节日写进提示词，不让 AI 编出奶奶、叔叔或别的节日", () => {
  const t = findTemplate("pov-gift");
  const { user } = shortConceptPrompt(t, "TC003", "", [], { cast: "Miller 家：Ryan（爸爸）、Emily（妈妈）、Leo（儿子）", holiday: "无节日" });
  assert.match(user, /出场人物只能是这几个人/);
  assert.match(user, /不要写生日、圣诞/);
  assert.doesNotMatch(user, /不同受众 \/ 节日/);
});

test("送礼模板用中文显示，但不改生成提示词", () => {
  const template = findTemplate("pov-gift");
  assert.equal(shortTemplateDisplay(template).label, "家长视角送礼");
  assert.match(shortTemplateDisplay(template).description, /评论里留下指定词/);
  assert.match(shortConceptPrompt(template, "TC003", "", []).user, /POV 送礼/);
});

test("首帧次数从这一版 3D 构图算起：换模型重存构图后，之前出的首帧不占默认次数", () => {
  const at = Date.parse("2026-12-01T00:00:00Z");
  const b1 = shot("b1", { stage: "comp_ok", compFile: `comp-b1-${at}.png` });
  const old = (n: number): GenJob => ({ ...job("b1", 0.04), id: `old-${n}`, kind: "frame", paramsHash: `o${n}`, createdAt: new Date(at - n * 60_000).toISOString() });
  const base = { kind: "frame" as const, shot: b1, video: video([b1]), paramsHash: "new", unitUsd: 0.04, seconds: 0, reason: "", overLimit: false };
  const q = quoteJob({ ...base, jobs: [old(1), old(2)] });
  assert.equal(q.attempt, 1);
  assert.equal(q.total, 3);
  assert.ok(!q.blocked.some((b) => b.includes("默认上限")), q.blocked.join("|"));
  const after = quoteJob({ ...base, jobs: [old(1), { ...old(3), id: "new-1", createdAt: new Date(at + 60_000).toISOString() }, { ...old(4), id: "new-2", createdAt: new Date(at + 120_000).toISOString() }], reason: "画面还不够好" });
  assert.equal(after.attempt, 3);
  assert.ok(after.blocked.some((b) => b.includes("默认上限")));
});

test("别家商标首帧重出不受默认次数上限拦截", () => {
  const at = Date.parse("2026-12-01T00:00:00Z");
  const b1 = shot("b1", { stage: "comp_ok", compFile: `comp-b1-${at}.png` });
  const base = { kind: "frame" as const, shot: b1, video: video([b1]), unitUsd: 0.04, seconds: 0, overLimit: false };
  const jobs = [1, 2].map((n) => ({
    ...job("b1", 0.04),
    id: `frame-${n}`,
    kind: "frame" as const,
    reason: "普通重做原因",
    createdAt: new Date(at + n * 60_000).toISOString(),
  }));
  const branded = quoteJob({ ...base, jobs, paramsHash: "new-brand", reason: `${BRAND_REDO}：别家商标：鞋上有标志` });
  assert.equal(branded.attempt, 3);
  assert.ok(!branded.blocked.some((b) => b.includes("默认上限")), branded.blocked.join("|"));
  assert.equal(branded.needsOverLimit, false);
  const ordinary = quoteJob({ ...base, jobs, paramsHash: "new-normal", reason: "画面还是不对" });
  assert.ok(ordinary.blocked.some((b) => b.includes("默认上限")), ordinary.blocked.join("|"));
});

test("拍摄者手首帧重出不受默认次数上限拦截，但仍受视频预算限制", () => {
  const at = Date.parse("2026-12-01T00:00:00Z");
  const b1 = shot("b1", { stage: "comp_ok", compFile: `comp-b1-${at}.png` });
  const jobs = [1, 2].map((n) => ({
    ...job("b1", 0.04),
    id: `frame-${n}`,
    kind: "frame" as const,
    createdAt: new Date(at + n * 60_000).toISOString(),
  }));
  const base = {
    kind: "frame" as const,
    shot: b1,
    video: video([b1]),
    jobs,
    unitUsd: 0.04,
    seconds: 0,
    paramsHash: "new-hand",
    reason: `${HAND_REDO}：前景手过大`,
    overLimit: false,
  };
  const hand = quoteJob(base);
  assert.equal(hand.attempt, 3);
  assert.ok(!hand.blocked.some((b) => b.includes("默认上限")), hand.blocked.join("|"));
  assert.equal(hand.needsOverLimit, false);
  const overBudget = quoteJob({ ...base, video: { ...video([b1]), budgetUsd: 0.05 }, paramsHash: "over-budget" });
  assert.ok(overBudget.blocked.some((b) => b.includes("超出本条视频预算")), overBudget.blocked.join("|"));
});

test("拍摄者手视频重出不受默认次数上限拦截，但仍受视频预算限制", () => {
  const b1 = shot("b1", { stage: "frame_ok", frameJobId: "frame-b1" });
  const jobs = [1, 2].map((n) => ({
    ...job("b1", 0.04),
    id: `video-${n}`,
    kind: "video" as const,
    createdAt: new Date(1_000 + n * 60_000).toISOString(),
  }));
  const base = {
    kind: "video" as const,
    shot: b1,
    video: video([b1]),
    jobs,
    unitUsd: 0.01,
    seconds: 4,
    paramsHash: "new-video-hand",
    reason: `${HAND_REDO}：第 2 秒手指数量不对（4 根）`,
    overLimit: false,
  };
  const hand = quoteJob(base);
  assert.equal(hand.attempt, 3);
  assert.ok(!hand.blocked.some((b) => b.includes("默认上限")), hand.blocked.join("|"));
  assert.equal(hand.needsOverLimit, false);
  const ordinary = quoteJob({ ...base, paramsHash: "new-video-ordinary", reason: "画面还不够好" });
  assert.ok(ordinary.blocked.some((b) => b.includes("默认上限")), ordinary.blocked.join("|"));
  const overBudget = quoteJob({ ...base, video: { ...video([b1]), budgetUsd: 0.05 }, paramsHash: "over-budget" });
  assert.ok(overBudget.blocked.some((b) => b.includes("超出本条视频预算")), overBudget.blocked.join("|"));
});
