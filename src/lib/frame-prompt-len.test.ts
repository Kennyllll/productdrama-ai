// 首帧提示词别写重复的话：定妆照说明合成一句；拍的人只露手时只写手
import { test } from "node:test";
import assert from "node:assert/strict";
import { frameLimit, refLines } from "@/lib/prompt-clean";
import { operatorPrompt } from "@/lib/shorts-operator";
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
  assert.ok(!/whole clip/.test(frame));
  assert.ok(frame.length < video.length - 300, `${frame.length} vs ${video.length}`);
});

test("首帧长度上限只卡 Sunburst，Seedream 不拦", () => {
  assert.equal(frameLimit("sunburst"), 5000);
  assert.equal(frameLimit("seedream"), Infinity);
});
