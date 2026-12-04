import { test } from "node:test";
import assert from "node:assert/strict";
import { SCENE_REF_OTHER, SCENE_REF_SAME, sceneLayoutTxt, sceneRefText } from "@/lib/shorts-set";
import { sceneRefVersion } from "@/lib/shorts-scenes";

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

test("场地照片：只挪了道具的新版本沿用最近一个版本的照片；室内不写房子、车库门、草坪", () => {
  const ver = (v: number, refJobId: string | null) => ({ v, items: [], refJobId, note: "", createdAt: "" });
  const sc = { versions: [ver(1, "a"), ver(2, null), ver(3, "c"), ver(4, null)] };
  assert.equal(sceneRefVersion(sc, sc.versions[1])?.refJobId, "a");
  assert.equal(sceneRefVersion(sc, sc.versions[3])?.refJobId, "c");
  assert.equal(sceneRefVersion(sc, sc.versions[2])?.refJobId, "c");
  assert.equal(sceneRefVersion({ versions: [ver(1, null)] }, ver(1, null)), null);
  assert.doesNotMatch(sceneLayoutTxt(false), /garage|driveway|lawn|tree/);
  assert.match(sceneLayoutTxt(true), /garage door/);
});
