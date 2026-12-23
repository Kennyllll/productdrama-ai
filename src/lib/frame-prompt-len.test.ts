// 首帧提示词别写重复的话：定妆照说明合成一句；拍的人只露手时只写手
import { test } from "node:test";
import assert from "node:assert/strict";
import { frameLimit, refLines } from "@/lib/prompt-clean";
import { HAND_ACTS, operatorPrompt, SELFIE_HAND_RULE } from "@/lib/shorts-operator";
import { autoLayout } from "@/lib/shorts-set";

test("连着 3 张定妆照、要求一样：合成一句，图号对得上", () => {
  const t = (w: string) => `is the approved casting photo of ${w}: the same face, age, hair, skin tone and build. Same clothes too. Ignore its plain gray background and standing pose.`;
  const out = refLines(["is a 3D blocking render", "is the product model", t("Person 1 (Daniel)"), t("Person 2 (Aiko)"), t("Person 3 (Kai)")]);
  assert.equal(out.length, 3);
  assert.equal(out[0], "Image 1 is a 3D blocking render");
  assert.match(out[2], /^Images 3–5 are the approved casting photos of Person 1 \(Daniel\), Person 2 \(Aiko\) and Person 3 \(Kai\), in that order/);
  assert.ok(out.join("\n").length < [t("a"), t("b"), t("c")].join("\n").length);
});

test("首帧里拍的人身体不入镜、只露手：只写手，不写整段视频的句子", () => {
  const l = autoLayout({ camera: "中景，手机手持", description: "" }, 1);
  const who = "Keiko, a 63-year-old woman, wearing a gray cardigan";
  const frame = operatorPrompt("stand+hand=point", l, who, true);
  const video = operatorPrompt("stand+hand=point", l, who);
  assert.match(frame, /^Only the free left hand of the person filming/);
  for (const prompt of [frame, video]) {
    assert.match(prompt, /3D hand's small apparent size and corner placement/);
    assert.match(prompt, /real adult hand/);
    assert.match(prompt, /held away from the lens/);
    assert.match(prompt, /natural skin, knuckles and nails/);
    assert.match(prompt, /Exactly five digits \(one thumb and four fingers\); cropping or curling can hide digits/);
    assert.match(prompt, /Only fingers and part of the palm show/);
    assert.match(prompt, /cropped at the bottom-left corner, with no wrist or sleeve/);
    assert.match(prompt, /10–12% of frame width, never over 15%/);
    assert.match(prompt, /only the index finger extended, all other fingers curled, never an open palm/);
  }
  assert.match(video, /slight motion blur/);
  assert.match(video, /The index finger points with a small natural bob toward the kid, then the hand relaxes/);
  assert.match(video, /It keeps moving gently through the whole clip and never freezes in place; it never gets bigger, never moves toward the lens, and never covers the product or anyone's face or body/);
  assert.ok(!/whole clip/.test(frame));
  assert.ok(frame.length < video.length - 300, `${frame.length} vs ${video.length}`);
});

test("每种手部动作都有具体视频动作，帧和视频都要求五指完整", () => {
  const l = autoLayout({ camera: "中景，手机手持", description: "" }, 1);
  const digits = "Exactly five digits (one thumb and four fingers)";
  const motions = [
    ["point", "The index finger points with a small natural bob toward the kid, then the hand relaxes; it stays in the bottom-left corner, in the bottom third of the frame."],
    ["wave", "It waves naturally from the wrist only: the elbow and forearm stay below the frame and do not move; the open relaxed hand rocks side to side 2–3 times at a normal, unhurried speed (about two swings per second), fingers loose and slightly apart, then lowers a little. The hand stays in the bottom-left corner the whole time: it never rises above the bottom third of the frame."],
    ["reach", "It reaches low toward the kid, palm down, sliding a little toward the kid along the bottom of the frame, then eases back; it stays in the bottom third of the frame."],
  ] as const;
  for (const [act, motion] of motions) {
    const frame = operatorPrompt(`stand+hand=${act}`, l, undefined, true);
    const video = operatorPrompt(`stand+hand=${act}`, l);
    assert.ok(frame.includes(digits), `${act} frame prompt must specify five digits`);
    assert.ok(video.includes(digits), `${act} video prompt must specify five digits`);
    assert.ok(video.includes(motion), `${act} video prompt must specify its natural motion`);
    if (act === "wave") assert.ok(frame.includes("caught mid-wave, open relaxed hand"));
  }
  const bodyFrame = operatorPrompt("stand+hand=wave", null, undefined, true);
  assert.ok(bodyFrame.includes("caught mid-wave, open relaxed hand"));
  assert.doesNotMatch(bodyFrame, /side to side|slight motion blur/);
});

test("手留在画面边缘，不遮产品：左右手、自订描述和自拍都适用", () => {
  for (const frame of [true, false]) {
    const rightHand = operatorPrompt("stand+hand=point+phoneL", null, undefined, frame);
    assert.match(rightHand, /cropped at the bottom-right corner/);
    assert.match(rightHand, /Leave visible space.*outlines of the product and people/);
    const customHand = operatorPrompt("free hand in foreground", null, undefined, frame);
    assert.match(customHand, /outside every person and product silhouette/);
    assert.match(customHand, /never over 15%/);
  }
  assert.match(SELFIE_HAND_RULE, /at body depth, away from the lens.*never crosses the product/);
  assert.match(SELFIE_HAND_RULE, /never over 15%.*extend only the index finger/);
});

test("空着的手动作写得自然", () => {
  assert.equal(HAND_ACTS.find((x) => x.id === "point")?.en, "pointing toward the kid with a relaxed index finger, other fingers loosely curled");
  assert.equal(HAND_ACTS.find((x) => x.id === "wave")?.en, "giving a small, loose wave");
  assert.equal(HAND_ACTS.find((x) => x.id === "reach")?.en, "reaching low toward the kid, palm facing down, fingers relaxed and slightly curled, as if about to steady the kid");
});

test("首帧长度上限只卡 Sunburst，Seedream 不拦", () => {
  assert.equal(frameLimit("sunburst"), 5000);
  assert.equal(frameLimit("seedream"), Infinity);
});
