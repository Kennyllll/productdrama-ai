import { test } from "node:test";
import assert from "node:assert/strict";
import { dropIgnored, parseStoryIssues, storyBlock, storyBlockIssues, storyHash, storyKey, storyRecovery, storyRewrites, storyStale, unifyScenePlan } from "@/lib/story-check";
import type { ShortShot, ShortVideoData } from "@/lib/shorts";

const shot = (id: string, caption: string, stage = "draft") => ({ id, beat: "b", stage, caption, description: "d", camera: "", productNote: "", framePrompt: "", motionPrompt: "" }) as unknown as ShortShot;
const vid = (): Pick<ShortVideoData, "shots" | "theme" | "themeText" | "families" | "storyCheck"> => ({ theme: "custom", themeText: "Boxing Day", shots: [shot("a", "But this trike has a parent handle!"), shot("b", "Ok", "comp_ok")] });

test("草稿可直接修剧本；旧的暂停原因可以重新检查，不用退回构图", () => {
  const v = vid();
  v.storyCheck = { hash: storyHash(v), at: "", pass: false, issues: [{ shotId: "a", kind: "continuity", quote: "living room", why: "场地是儿童房" }], fixed: [], usd: 0 };
  assert.equal(storyRecovery(v, "a"), "repair");
  assert.equal(storyRecovery(v, "b"), null);
  assert.equal(storyRecovery(v), "repair");
  v.shots[0].caption = "in her room";
  assert.equal(storyRecovery(v, "a", "剧本对账没过，没出图"), "check");
  assert.equal(storyRecovery(v, "a", "网络中断"), null);
});

test("剧本改过：上次对账作废，不拦", () => {
  const v = vid();
  v.storyCheck = { hash: storyHash(v), at: "", pass: false, issues: [{ shotId: "b", kind: "holiday", quote: "Father's Day", why: "节日是 Boxing Day" }], fixed: [], usd: 0 };
  assert.equal(storyStale(v), false);
  const block = storyBlock(v, "b");
  assert.match(block, /^#2 b：节日是 Boxing Day。还没出图/);
  assert.ok(!block.includes("一键改掉"));
  assert.ok(!block.includes("去看"));
  assert.ok(!block.includes("K3"));
  assert.ok(!block.includes("Father's Day"));
  assert.equal(storyBlock(v, "a"), "");
  assert.equal(storyBlock(v, "b", "video"), "", "首帧已出：问题不在动作和字幕里，出视频不拦");
  v.shots[1].caption = "Get yours for Father's Day";
  v.storyCheck.hash = storyHash(v);
  assert.match(storyBlock(v, "b", "video"), /^#2 b：节日是 Boxing Day。还没出图/);
  assert.ok(!storyBlock(v, "b", "video").includes("Father's Day"));
  v.shots[1].caption = "Get yours today.";
  assert.equal(storyStale(v), true);
  assert.equal(storyBlock(v, "b"), "");
});

test("剧本拦截原因去掉句末句号，避免出现重复句号", () => {
  const v = vid();
  v.storyCheck = { hash: storyHash(v), at: "", pass: false, issues: [{ shotId: "b", kind: "continuity", quote: "", why: "地点不一致。。" }], fixed: [], usd: 0 };
  assert.match(storyBlock(v, "b"), /地点不一致。还没出图/);
  assert.ok(!storyBlock(v, "b").includes("。。"));
});

test("按首帧或视频过滤剧本问题，过期检查不拦", () => {
  const v = vid();
  v.shots[1].caption = "Get yours for Father's Day";
  v.shots[1].motionPrompt = "The rider falls over";
  const captionIssue = { shotId: "b", kind: "holiday" as const, quote: "Father's Day", why: "节日不对" };
  const motionIssue = { shotId: "b", kind: "negative" as const, quote: "falls over", why: "产品摔倒" };
  const descriptionIssue = { shotId: "b", kind: "people" as const, quote: "family portrait", why: "人物不对" };
  v.storyCheck = { hash: storyHash(v), at: "", pass: false, issues: [captionIssue, motionIssue, descriptionIssue], fixed: [], usd: 0 };
  assert.deepEqual(storyBlockIssues(v, "b", "frame"), [captionIssue, motionIssue, descriptionIssue]);
  assert.deepEqual(storyBlockIssues(v, "b", "video"), [captionIssue, motionIssue]);
  assert.deepEqual(storyBlockIssues(v, "missing"), []);
  v.storyCheck.hash = "stale";
  assert.deepEqual(storyBlockIssues(v, "b"), []);
});

test("K3 返回：草稿可改所有文字，已开始制作的只改字幕，已采用的跳过", () => {
  const v = vid();
  v.shots.push(shot("c", "Already made", "accepted"));
  const issues = parseStoryIssues([
    { shotId: "a", kind: "feature", quote: "parent handle", why: "产品没有推杆" },
    { shotId: "x", kind: "feature", why: "?" },
    { shotId: "a", kind: "style", why: "?" },
    { shotId: "b", kind: "holiday", why: "节日不对" },
    { shotId: "c", kind: "people", why: "人物不对" },
  ], v);
  assert.equal(issues.length, 3);
  const rw = storyRewrites([
    { shotId: "a", caption: "Quiet EVA wheels.", description: "draft description", camera: "draft camera", productNote: "draft product", framePrompt: "draft frame", motionPrompt: "draft motion" },
    { shotId: "b", caption: "Use it today.", description: "do not change", camera: "do not change", productNote: "do not change", framePrompt: "do not change", motionPrompt: "do not change" },
    { shotId: "c", caption: "accepted caption", description: "do not change" },
  ], v, [...issues, { shotId: "b", kind: "holiday", quote: "", why: "x" }, { shotId: "c", kind: "people", quote: "", why: "x" }]);
  assert.deepEqual(rw, [
    { shotId: "a", fields: { caption: "Quiet EVA wheels.", description: "draft description", camera: "draft camera", productNote: "draft product", framePrompt: "draft frame", motionPrompt: "draft motion" }, changes: [] },
    { shotId: "b", fields: { caption: "Use it today." }, changes: [] },
  ]);
  assert.deepEqual(storyRewrites([{ shotId: "b", description: "no caption" }], v, [{ shotId: "b", kind: "holiday", quote: "", why: "x" }]), []);
  const all = storyRewrites([{ shotId: "b", caption: "Get yours today.", changes: [{ quote: "Father's Day", now: "today" }] }], v, [{ shotId: "b", kind: "holiday", quote: "", why: "x" }], true);
  assert.deepEqual(all, [{ shotId: "b", fields: { caption: "Get yours today." }, changes: [{ quote: "Father's Day", now: "today" }] }], "一键改掉：已采用的也改文字");
});

const sceneShot = (
  id: string,
  sceneId: string,
  overrides: Partial<Pick<ShortShot, "stage" | "hook" | "endCard" | "scenePinned">> = {},
): Parameters<typeof unifyScenePlan>[0][number] => ({
  id,
  stage: "draft",
  scene: { id: sceneId } as NonNullable<ShortShot["scene"]>,
  hook: undefined,
  endCard: false,
  scenePinned: false,
  ...overrides,
});

test("统一场地：多数场地获胜，平票按首个非自拍镜头", () => {
  assert.deepEqual(unifyScenePlan([
    sceneShot("bedroom-1", "bedroom"),
    sceneShot("living", "living"),
    sceneShot("bedroom-2", "bedroom"),
  ]), [{ shotId: "living", sceneId: "bedroom" }]);
  assert.deepEqual(unifyScenePlan([
    sceneShot("first", "living"),
    sceneShot("second", "bedroom"),
  ]), [{ shotId: "second", sceneId: "living" }]);
});

test("统一场地：保留手动钉住的镜头，不把自拍开头或片尾计入场地票数", () => {
  assert.deepEqual(unifyScenePlan([
    sceneShot("pinned-bedroom", "bedroom", { scenePinned: true }),
    sceneShot("bedroom", "bedroom"),
    sceneShot("pinned-living", "living", { scenePinned: true }),
  ]), []);
  const plan = unifyScenePlan([
    sceneShot("selfie", "living", { hook: { name: "自拍", selfie: true } }),
    sceneShot("bedroom-1", "bedroom"),
    sceneShot("bedroom-2", "bedroom"),
    sceneShot("living-body", "living"),
    sceneShot("end", "living", { endCard: true }),
  ]);
  assert.deepEqual(plan, [{ shotId: "living-body", sceneId: "bedroom" }]);
});

test("统一场地：不移动非草稿镜头", () => {
  assert.deepEqual(unifyScenePlan([
    sceneShot("bedroom-1", "bedroom"),
    sceneShot("bedroom-2", "bedroom"),
    sceneShot("locked", "living", { stage: "frame_ok" }),
  ]), []);
});

test("点过「不用管」的问题：再报同一句（原话长短不同）也跳过", () => {
  const i = { shotId: "a", kind: "people" as const, quote: "blonde curls", why: "x" };
  const ign = [storyKey(i)];
  assert.deepEqual(dropIgnored([{ ...i, quote: "toddler Zoe (blonde curls)" }], ign), []);
  assert.equal(dropIgnored([{ ...i, kind: "holiday" }], ign).length, 1, "种类不同不算");
  assert.equal(dropIgnored([{ ...i, shotId: "b" }], ign).length, 1, "别的镜头不算");
});
