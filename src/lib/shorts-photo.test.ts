import assert from "node:assert/strict";
import test from "node:test";
import { autoLayout, extraPhotoOk, faceFix, keepPrevFrame, mirrorAngle, missingSidePhoto, nearestPhoto, photoFacingNote, photoUsable, productView, rideDirText, sideCam, sideUnknown } from "./shorts-set";
import type { SetLayout } from "./production-repo";

const photos = ["00-hero", "01-45deg", "02-side", "03-back", "04-seat", "07-rear-basket", "左侧", "背面", "左前 45°"].map((angle) => ({ angle }));
const at = (x: number, y: number) => productView({ camPos: [x, y, 0.5], lookAt: [0, 0, 0.35], bike: [0, 0], bikeYaw: 0 } as SetLayout)!;

test("同角度实物照按最接近的角度挑：左后斜拍用左侧照，不用正后方照", () => {
  assert.equal(nearestPhoto(at(-0.82, -0.38), photos)?.angle, "左侧");
  assert.equal(nearestPhoto(at(0, -1), photos)?.angle, "03-back");
  assert.equal(nearestPhoto(at(-0.8, 0.8), photos)?.angle, "左前 45°");
  // 没有正面照：车头正对镜头时用 45° 照
  assert.ok(["00-hero", "01-45deg", "左前 45°"].includes(nearestPhoto(at(0, 1), photos)?.angle ?? ""));
});

test("拍车把 / 脚踏的特写：自动摆成车头斜对镜头，不从车后面拍", () => {
  const l = autoLayout({ camera: "特写，低角度，拍手和脚与产品的交互", description: "特写：Leo 的小手抓住黑色车把把手，然后一只脚踩上前轮的脚踏" }, 2);
  assert.equal(productView(l)?.kind, "front34");
  const far = autoLayout({ camera: "中景", description: "Ryan 握住车把" }, 2);
  assert.equal(productView(far)?.kind, "rear34");
});

// TC003 #4：机位在车的右后方，车头朝画面右边
const tc003 = ["00-hero", "01-45deg", "02-side", "03-back", "04-seat", "左侧", "背面", "左前 45°"].map((angle) => ({ angle }));
const shot4 = { camPos: [1.23, -1.03, 1.5], lookAt: [0, 0, 0.27], bike: [0, 0], bikeYaw: 0 } as SetLayout;

test("看得到车侧面的镜头：不用没写左右的侧面照（可能是另一边，车头会画反）", () => {
  const pv = productView(shot4)!;
  assert.equal(pv.kind, "rear34");
  assert.equal(pv.lr, "right");
  assert.ok(["03-back", "背面"].includes(nearestPhoto(pv, tc003)?.angle ?? ""));
  assert.equal(sideUnknown("02-side"), true);
  assert.equal(sideUnknown("左侧"), false);
  assert.equal(sideUnknown("03-back"), false);
});

test("实物照写明拍的是哪一面、只照零件，并写这一镜车头朝哪", () => {
  const pv = productView(shot4)!;
  const n = photoFacingNote(pv, "左侧");
  assert.match(n, /left side, the opposite side from this shot/);
  assert.match(n, /never which way it faces/);
  assert.match(n, /frame right/);
  assert.doesNotMatch(photoFacingNote(pv, "背面"), /opposite/);
});

test("镜头朝另一边、每个人都有定妆照：不发上一镜画面", () => {
  assert.equal(keepPrevFrame(true, true), false);
  assert.equal(keepPrevFrame(true, false), true);
  assert.equal(keepPrevFrame(false, true), true);
});

test("从后面拍不到脸：机位栏写了从后面拍就把机位挪到侧面，没写就转车头", () => {
  const pv = productView(shot4);
  const figs = [{ onProduct: true, action: "Leo坐在座椅上自己蹬脚踏，笑出声，回头看了一眼 Ryan" }];
  assert.equal(faceFix(pv, true, figs), "side");
  assert.equal(faceFix(pv, false, figs), "turn");
  assert.equal(faceFix(pv, true, [{ onProduct: true, action: "Leo回头看了一眼 Ryan" }]), "side");
  assert.equal(faceFix(pv, true, [{ onProduct: true, action: "Leo坐在座椅上蹬脚踏" }]), null);
  const moved = productView({ ...shot4, ...sideCam(shot4) })!;
  assert.equal(moved.kind, "side");
  assert.equal(moved.lr, "right");
  assert.equal(faceFix(moved, true, figs), null);
  assert.ok(Math.abs(Math.hypot(...sideCam(shot4).camPos.slice(0, 2) as [number, number]) - Math.hypot(1.23, 1.03)) < 0.02);
});

test("一键摆好：机位栏写侧后方、画面要看脸，机位放在车的侧面", () => {
  for (const i of [0, 1, 2, 3]) {
    const l = autoLayout({ camera: "中景，从侧后方拍，手持跟拍", description: "Leo 坐在座椅上蹬脚踏，笑出声，回头看了一眼 Ryan" }, i);
    assert.equal(productView(l)?.kind, "side");
  }
  assert.equal(productView(autoLayout({ camera: "中景，从侧后方拍", description: "Leo 骑车往前走" }, 0))?.kind, "rear34");
});

test("默认运镜是手持微晃；「推三轮车」不算推镜头", () => {
  assert.equal(autoLayout({ camera: "中景，从侧后方拍，手持跟拍", description: "Ryan 在后方轻轻推三轮车" }, 3).move?.kind, "handheld");
});

test("正侧面拍车的右边：不发左侧照（等于镜像），改用背面照", () => {
  const pv = productView({ ...shot4, camPos: [1.58, -0.28, 1.5] })!;
  assert.equal(pv.kind, "side");
  assert.equal(pv.lr, "right");
  assert.equal(photoUsable(pv, "左侧"), false);
  assert.equal(photoUsable(pv, "左前 45°"), false);
  assert.equal(photoUsable(pv, "02-side"), false);
  assert.equal(photoUsable(pv, "右侧"), true);
  assert.equal(photoUsable(pv, "背面"), true);
  assert.equal(photoUsable(pv, "04-seat"), true);
  assert.ok(["03-back", "背面"].includes(nearestPhoto(pv, tc003)?.angle ?? ""));
  assert.equal(nearestPhoto(pv, [...tc003, { angle: "右侧" }])?.angle, "右侧");
});

test("3D 人偶不透明、提示词写明画成普通不透明衣服（半透明人偶会被画成透明塑料衣服）", async () => {
  const fs = await import("node:fs");
  const mesh = fs.readFileSync("src/components/shorts/scene-mesh.ts", "utf8");
  const fig = mesh.slice(mesh.indexOf("export function buildFigure"), mesh.indexOf("const hip = V(p.hip)"));
  assert.doesNotMatch(fig, /mat\([^)]*\],\s*[\d.]+,\s*0\.\d+\)/);
  assert.match(fs.readFileSync("src/app/short-actions.ts", "utf8"), /ordinary opaque fabric clothes, never see-through/);
});

test("拍车右侧却没有右侧实物照：出图前拦下、提示补拍；左侧照和没写左右的侧面照都不算", () => {
  const names = photos.map((p) => p.angle);
  assert.equal(missingSidePhoto(at(1, -0.1), names), "右侧");
  assert.equal(missingSidePhoto(at(0.8, 0.8), names), "右前 45°");
  assert.equal(missingSidePhoto(at(0.8, -0.8), names), "右后 45°");
  assert.equal(missingSidePhoto(at(1, -0.1), [...names, "右后 45°"]), null);
  assert.equal(missingSidePhoto(at(-1, -0.1), names), null);
  assert.equal(missingSidePhoto(at(0, -1), names), null);
  assert.equal(missingSidePhoto(at(0, 1), names), null);
});

test("左右一样的产品：左侧照翻转当右侧照，补上缺的那一面；正面、背面、细节、没写左右的照片不翻", () => {
  assert.equal(mirrorAngle("左侧"), "右侧");
  assert.equal(mirrorAngle("左前 45°"), "右前 45°");
  assert.equal(mirrorAngle("右后 45°"), "左后 45°");
  for (const t of ["02-side", "01-45deg", "背面", "正面", "04-seat"]) assert.equal(mirrorAngle(t), null, t);
  const names = photos.map((p) => p.angle);
  const withMirror = [...names, ...names.flatMap((t) => mirrorAngle(t) ?? [])];
  assert.equal(missingSidePhoto(at(1, -0.1), withMirror), null);
  assert.equal(missingSidePhoto(at(0.8, 0.8), withMirror), null);
  assert.equal(nearestPhoto(at(1, -0.1), withMirror.map((angle) => ({ angle })))?.angle, "右侧");
});

test("产品照提示词写明不许加照片里没有的标志、贴纸、字（出图曾在前筐上编出一个徽标）", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync("src/app/short-actions.ts", "utf8");
  assert.match(src, /no extra badges, emblems, reflectors, lights, stickers or text/);
  assert.equal(src.match(/draw every part exactly like it\. \$\{NO_EXTRA\}|its shape matches the exact 3D render above\. \$\{NO_EXTRA\}/g)?.length, 2);
});

test("附带照：从左后方拍车，不发车前方的照片、没写左右的侧面照；细节照照发", () => {
  const pv = { deg: 135, lr: "left" as const };
  assert.equal(extraPhotoOk(pv, "01-45deg"), false);
  assert.equal(extraPhotoOk(pv, "00-hero"), false);
  assert.equal(extraPhotoOk(pv, "02-side"), false);
  assert.equal(extraPhotoOk(pv, "03-back"), true);
  assert.equal(extraPhotoOk(pv, "左侧"), true);
  assert.equal(extraPhotoOk(pv, "05-logo-frame"), true);
  assert.equal(extraPhotoOk({ deg: 0, lr: "left" }, "03-back"), false);
});

test("骑着走的镜头写明车往画面哪边走：车头朝左就只往左", () => {
  // TC003 #3：机位在左前方，车头朝画面左边，Emily 在右边；文字写「从她身边经过」时视频里车倒着往右退
  const l = { camPos: [-1.19, 0.68, 0.8], lookAt: [0, 0, 0.72], bike: [0, 0], bikeYaw: 0 } as SetLayout;
  assert.equal(productView(l)?.lr, "left");
  assert.match(rideDirText(l), /rolls toward the left side of the frame, never toward the right/);
  assert.match(rideDirText(shot4), /toward the right side/);
  assert.equal(rideDirText({ camPos: [0, 1, 0.5], lookAt: [0, 0, 0.35], bike: [0, 0], bikeYaw: 0 } as SetLayout), "");
});
