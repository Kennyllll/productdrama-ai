// 首帧提示词别写重复的话，拍摄者一直留在镜头后。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { frameLimit, refLines } from "@/lib/prompt-clean";
import { DIRECT_ADDRESS_RULE, OFF_CAMERA_RULE, operatorPrompt, withoutFilmerGestures } from "@/lib/shorts-operator";

test("连着 3 张定妆照、要求一样：合成一句，图号对得上", () => {
  const t = (w: string) => `is the approved casting photo of ${w}: the same face, age, hair, skin tone and build. Same clothes too. Ignore its plain gray background and standing pose.`;
  const out = refLines(["is a 3D blocking render", "is the product model", t("Person 1 (Daniel)"), t("Person 2 (Aiko)"), t("Person 3 (Kai)")]);
  assert.equal(out.length, 3);
  assert.equal(out[0], "Image 1 is a 3D blocking render");
  assert.match(out[2], /^Images 3–5 are the approved casting photos of Person 1 \(Daniel\), Person 2 \(Aiko\) and Person 3 \(Kai\), in that order/);
  assert.ok(out.join("\n").length < [t("a"), t("b"), t("c")].join("\n").length);
});

test("正常镜头和对镜讲解都禁止拍摄者的手或胳膊入镜", () => {
  assert.equal(operatorPrompt(), OFF_CAMERA_RULE);
  assert.match(operatorPrompt("Maya"), /No camera-person hands or arms in frame/);
  assert.match(OFF_CAMERA_RULE, /on-screen cast may still use their own hands/);
  assert.match(DIRECT_ADDRESS_RULE, /mounted phone.*presenter does not hold or operate it/);
  assert.match(DIRECT_ADDRESS_RULE, /presenter's hands and arms below the crop/);
});

test("旧分镜里的拍摄者手势不再进提示词，不删孩子的握把动作和画外说话", () => {
  const old = "The kid holds the grips. The camera operator's left hand points. The filmer says hello from behind the camera.";
  assert.equal(withoutFilmerGestures(old), "The kid holds the grips. The filmer says hello from behind the camera.");
  assert.equal(withoutFilmerGestures("孩子握住车把，拍摄者右手入镜。"), "孩子握住车把，");
});

test("实际首帧、视频和 3D 截图路径都使用无拍摄者入镜规则", () => {
  const actions = readFileSync("src/app/short-actions.ts", "utf8");
  const frame = actions.slice(actions.indexOf("function framePromptOf("), actions.indexOf("function videoPromptOf("));
  const video = actions.slice(actions.indexOf("function videoPromptOf("), actions.indexOf("async function prepare("));
  assert.match(frame, /selfieFrameText\(selfieWho\(v, s\)\) : operatorPrompt\(/);
  assert.match(video, /const op = operatorPrompt\(/);
  assert.match(video, /OFF_CAMERA_RULE/);
  const renderer = readFileSync("src/components/production/Set3D.tsx", "utf8");
  assert.doesNotMatch(renderer, /buildFreeHand|handGroup|opGroup/);
  assert.match(renderer, /buildFigure\(f.kind/);
});

test("首帧长度上限只卡 Sunburst，Seedream 不拦", () => {
  assert.equal(frameLimit("sunburst"), 5000);
  assert.equal(frameLimit("seedream"), Infinity);
});
