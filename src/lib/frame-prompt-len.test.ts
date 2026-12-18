// 首帧提示词别写重复的话：定妆照说明合成一句；拍的人只露手时只写手
import { test } from "node:test";
import assert from "node:assert/strict";
import { frameLimit, refLines } from "@/lib/prompt-clean";
import { HAND_ACTS, operatorPrompt } from "@/lib/shorts-operator";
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
    assert.match(prompt, /3D blocking hand is only a rough position-and-size marker/);
    assert.match(prompt, /real adult hand/);
    assert.match(prompt, /closest thing to the lens/);
    assert.match(prompt, /same room light/);
    assert.match(prompt, /natural skin, knuckle creases, nails and five fingers/);
    assert.match(prompt, /little wrist\/cuff, cropped by the frame corner and no wider than one sixth/);
    assert.match(prompt, /cuff is from the filmer's clothes described above/);
  }
  assert.match(video, /slight motion blur/);
  assert.match(video, /moves slightly and naturally, never frozen, growing or reaching toward the lens/);
  assert.ok(!/whole clip/.test(frame));
  assert.ok(frame.length < video.length - 300, `${frame.length} vs ${video.length}`);
});

test("空着的手动作写得自然", () => {
  assert.equal(HAND_ACTS.find((x) => x.id === "point")?.en, "pointing toward the kid with a relaxed index finger, other fingers loosely curled");
  assert.equal(HAND_ACTS.find((x) => x.id === "wave")?.en, "giving a small, loose wave");
  assert.equal(HAND_ACTS.find((x) => x.id === "reach")?.en, "reaching out low with an open, relaxed palm, as if ready to steady the kid");
});

test("首帧长度上限只卡 Sunburst，Seedream 不拦", () => {
  assert.equal(frameLimit("sunburst"), 5000);
  assert.equal(frameLimit("seedream"), Infinity);
});
