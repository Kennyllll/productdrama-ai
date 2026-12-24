import { test } from "node:test";
import assert from "node:assert/strict";
import { frameProductIssues, shortFrameCheckPrompt, shortVideoCheckPrompt, withFilmerHandIssue } from "./vision-qa";
import { allowedPropPrompt, isUnscriptedPropIssue, SHORT_PROP_RULE } from "./short-props";
import { boxItem, scenePropAllowList, sceneText } from "./shorts-scenes";
import { frameFixPlan } from "./frame-fix";
import { PRODUCT_FRAMING_RULE } from "./shorts-set";
import { afterLogoLock, trimAdvice } from "./video-trim";

test("unscripted props require a redo, but approved set dressing remains allowed", () => {
  const room = { id: "room", projectId: "p", name: "儿童房", description: "framed wall art", special: "", outdoor: false, versions: [], updatedAt: "" };
  const items = ["bed", "shelf", "window", "plant", "garland", "box", "tree"].map((type) =>
    boxItem({ lo: [0, 0, 0], hi: [1, 1, 1], rgb: [0, 0, 0] }, type, type === "tree" ? "christmas" : type === "garland" ? "birthday" : undefined),
  );
  const setDressing = scenePropAllowList(room, { v: 1, items, refJobId: null, note: "", createdAt: "" }, { id: room.id, v: 1, theme: "birthday" });
  assert.match(setDressing, /bed; bookshelf; window; potted plant; garland; framed wall art/);
  assert.doesNotMatch(setDressing, /gift|tree/);
  const issue = "未安排的道具：画面右侧有一个包装好的礼物盒。";
  for (const prompt of [
    shortFrameCheckPrompt({ productName: "bike", productFacts: "", framePrompt: "", description: "", facts3d: "", holiday: "Boxing Day", noBox: false, setDressing }),
    shortVideoCheckPrompt({ productName: "bike", productFacts: "", productAbsent: false, setDressing }),
  ]) {
    assert.ok(prompt.includes(SHORT_PROP_RULE));
    assert.ok(prompt.includes(setDressing));
    assert.ok(prompt.includes(allowedPropPrompt(setDressing)));
    assert.match(prompt, /Never flag approved room architecture, furniture or decor/);
    assert.match(prompt, /未安排的道具/);
  }
  assert.ok(isUnscriptedPropIssue(issue));
  assert.deepEqual(frameFixPlan({ issues: [issue] }), { ignore: [], redo: [issue] });
});

test("no-occasion generation and QA reject decorations from room notes and references", () => {
  const room = { id: "room", projectId: "p", name: "客厅", description: "HAPPY BIRTHDAY banner", special: "Add gift boxes and bunting", outdoor: false, versions: [], updatedAt: "" };
  const items = ["sofa", "balloon", "garland", "cake", "gift", "xmas_tree"].map((type) =>
    boxItem({ lo: [0, 0, 0], hi: [1, 1, 1], rgb: [0, 0, 0] }, type, type === "cake" ? "birthday" : type === "xmas_tree" ? "christmas" : undefined));
  const version = { v: 1, items, refJobId: null, note: "", createdAt: "" };
  const shot = { id: room.id, v: 1, theme: "none" };
  const setDressing = scenePropAllowList(room, version, shot);
  assert.match(setDressing, /sofa/);
  assert.doesNotMatch(setDressing, /balloon|bunting|banner|gift|cake|Christmas/i);
  assert.match(sceneText(room, version, shot), /No holiday decorations/);
  const birthday = scenePropAllowList(room, version, { ...shot, theme: "birthday" });
  assert.match(birthday, /birthday cake/);
  assert.doesNotMatch(birthday, /Christmas tree|gift boxes/);
  const frame = { productName: "bike", productFacts: "", framePrompt: "", description: "", facts3d: "", holiday: "none", noBox: false, setDressing };
  for (const prompt of [
    shortFrameCheckPrompt(frame),
    shortFrameCheckPrompt({ ...frame, car: { person: "Zoe" } }),
    shortVideoCheckPrompt({ productName: "bike", productFacts: "", productAbsent: false, setDressing, holiday: "none" }),
  ]) {
    assert.match(prompt, /Occasion rule \(none\):.*balloons, bunting, banners, birthday cake, wrapped gifts, gift boxes/);
    assert.match(prompt, /Remove them from all references/);
    assert.match(prompt, /even when present in the script, approved set dressing or reference/);
  }
});

test("首帧和视频质检认可分镜写明的表情和视线，不豁免遮挡或物理问题", () => {
  const description = "Zoe 坐在平衡车座椅上，微笑看向镜头。";
  const base = { productName: "平衡车", productFacts: "", description, framePrompt: "Zoe smiles at the camera.", facts3d: "Zoe rides with both hands on the grips.", holiday: "none", noBox: true };
  const reel = { productName: base.productName, productFacts: "", shotText: `${description} She then looks down.` };
  for (const prompt of [
    shortFrameCheckPrompt({ ...base, realismRef: Buffer.alloc(0) }),
    shortFrameCheckPrompt({ ...base, car: { person: "Zoe" } }),
    shortVideoCheckPrompt({ ...reel, productAbsent: false }),
    shortVideoCheckPrompt({ ...reel, productAbsent: true }),
  ]) {
    assert.ok(prompt.includes(description));
    assert.match(prompt, /explicitly scripted action, gaze or expression.*intentional/);
    assert.match(prompt, /does not excuse impossible anatomy, unsupported products, or any filming hand or arm in frame/);
    assert.match(prompt, /Fail for even a small part of the operator’s hand or arm/);
    assert.match(prompt, /"filmerHandVisible": boolean/);
  }
  const realism = { ...base, realismRef: Buffer.alloc(0) };
  for (const description of ["Zoe 坐着微笑。", "Zoe 转头看向镜头。", "Zoe looks directly into the camera."]) {
    const prompt = shortFrameCheckPrompt({ ...realism, description, framePrompt: "" });
    assert.match(prompt, /Do not flag smiling or looking into the lens as posing/);
    assert.doesNotMatch(prompt, /model-like posing or beaming/);
    assert.match(prompt, /waxy, plastic or airbrushed skin/);
  }
  for (const description of ["Zoe 双手握住把手，拍摄者在镜头后提醒孩子：看这边。", "Zoe 不要微笑或看向镜头。", "Zoe does not smile or look at the camera."]) {
    const prompt = shortFrameCheckPrompt({ ...realism, description, framePrompt: "" });
    assert.match(prompt, /only if neither the shot description nor the frame notes calls for it/);
    assert.match(prompt, /unscripted model-like posing or beaming/);
  }
  assert.match(shortFrameCheckPrompt({ ...base, selfie: true }), /Looking into the lens is expected in a selfie/);
});

test("video QA checks the saved camera move rather than requiring a fixed camera", () => {
  const base = { productName: "平衡车", productFacts: "", productAbsent: false };
  assert.match(shortVideoCheckPrompt(base), /The person filming stands in one place/);
  const prompt = shortVideoCheckPrompt({ ...base, cameraMove: "Camera: push closer." });
  assert.match(prompt, /saved camera move is intentional: Camera: push closer/);
  assert.doesNotMatch(prompt, /The person filming stands in one place/);
});

test("presentation QA enforces framing and logo readability without asking a still to move", () => {
  const frame = { productName: "product", productFacts: "", framePrompt: "", description: "", facts3d: "", holiday: "none", noBox: false };
  const video = { productName: frame.productName, productFacts: "", productAbsent: false, hasPeople: true };
  for (const prompt of [shortFrameCheckPrompt(frame), shortVideoCheckPrompt(video)]) {
    assert.ok(prompt.includes(PRODUCT_FRAMING_RULE));
    assert.match(prompt, /missing, hidden or unreadable logo/);
  }
  assert.ok(!shortFrameCheckPrompt({ ...frame, closeUp: true }).includes(PRODUCT_FRAMING_RULE));
  assert.match(shortVideoCheckPrompt(video), /frozen like a still photograph/);
  assert.doesNotMatch(shortVideoCheckPrompt({ ...video, hasPeople: false }), /frozen like a still photograph/);
  const issues = ["构图展示：第 3 秒前轮被裁掉了", "产品标志：第 3 秒字标读不清", "人物动作：第 3 秒还没做转头动作"];
  const timing = { trimStart: 0, useSeconds: 4, genSeconds: 4 };
  assert.deepEqual(frameFixPlan({ issues }), { ignore: [], redo: issues });
  assert.deepEqual(trimAdvice(issues, timing).keep, issues);
  assert.equal(afterLogoLock({ pass: false, issues }, timing), null);
});

const bad = (part: string, note = "") => ({ part, visible: "clear", same: "no", note });

test("rule #1 product issues need a majority of looks", () => {
  const runs = [[bad("seat backrest", "靠背没有孔")], [bad("Seat backrest ", "靠背是实心的")], [bad("handlebar stem", "立管是直的")]];
  assert.deepEqual(frameProductIssues(runs), ["靠背没有孔"]);
});

test("hidden, unclear or unsure parts never fail rule #1", () => {
  const runs = [0, 1, 2].map(() => [
    { part: "seat backrest", visible: "partly", same: "no", note: "看不到孔" },
    { part: "pedals and cranks", visible: "clear", same: "unsure", note: "" },
    { part: "wheels", visible: "clear", same: "yes", note: "" },
  ]);
  assert.deepEqual(frameProductIssues(runs), []);
});

test("one look counts once per part and falls back to the part name", () => {
  assert.deepEqual(frameProductIssues([[bad("logo"), bad("logo")], [bad("logo")], []]), ["logo和实物不一样"]);
  assert.deepEqual(frameProductIssues([[bad("logo")], "junk", null]), []);
});

test("拍摄者的手或胳膊一露出就报错，孩子的手照常检查", () => {
  const issues = ["孩子的手没碰到握把"];
  assert.deepEqual(withFilmerHandIssue(issues, false), issues);
  assert.deepEqual(withFilmerHandIssue([], true), ["拍摄者的手：画面里露出了拍摄者的手或胳膊，拍摄者应留在镜头后。"]);
  assert.deepEqual(withFilmerHandIssue([...issues, "拍摄者的手：重复提示"], true, 0), [
    ...issues, "拍摄者的手：第 0 秒：画面里露出了拍摄者的手或胳膊，拍摄者应留在镜头后。",
  ]);
  const video = shortVideoCheckPrompt({ productName: "平衡车", productFacts: "", productAbsent: false, directAddress: true });
  assert.match(video, /Do NOT count the rider’s or any other visible cast member’s normal hands or arms/);
  assert.match(video, /mounted phone.*hands and arms below the crop/);
  assert.match(video, /filmerHandTime/);
});
