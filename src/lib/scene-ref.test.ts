import { test } from "node:test";
import assert from "node:assert/strict";
import { SCENE_REF_OTHER, SCENE_REF_SAME, sceneRefText } from "@/lib/shorts-set";

test("场地照片：和这一镜朝向差 60° 以内才照它的左右布局；旧图 / 朝向差得多只照材质，不许把画面镜像（TC003 #5 整张画反）", () => {
  const ref = { camPos: [0, -4, 1.5], lookAt: [0, 4, 1] };
  assert.equal(sceneRefText(ref, { camPos: [-0.5, -2, 1.5], lookAt: [0.3, 0, 0.3] }), SCENE_REF_SAME);
  assert.equal(sceneRefText(ref, { camPos: [3, 0, 1.5], lookAt: [0, 0, 0.3] }), SCENE_REF_OTHER);
  assert.equal(sceneRefText(null, { camPos: [0, -2, 1.5], lookAt: [0, 0, 0.3] }), SCENE_REF_OTHER);
  assert.match(SCENE_REF_OTHER, /Never copy its viewpoint or its left-right arrangement/);
  assert.match(SCENE_REF_OTHER, /Never mirror Image 1/);
});

test("TC003 #5 第 2 次：已有这一面的真实照片就不发翻转图；检查不要求伸手摸前筐的小孩握车把", async () => {
  const fs = await import("node:fs");
  const act = fs.readFileSync("src/app/short-actions.ts", "utf8");
  assert.match(act, /side\.file !== ph\?\.file && !\(side\.mirrored && ph\)/);
  assert.match(act, /if \(logo && \(ph\?\.mirrored \|\| \(sideOk && side\?\.mirrored\)\)\) out\.push\(\{ text: LOGO_TXT/);
  const qa = fs.readFileSync("src/lib/vision-qa.ts", "utf8");
  assert.match(qa, /unless the 3D blocking gives that rider's hands another action/);
});
