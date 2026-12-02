import assert from "node:assert/strict";
import test from "node:test";
import { autoLayout, keepPrevFrame, nearestPhoto, photoFacingNote, productView, sideUnknown, turnToFace } from "./shorts-set";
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

test("机位栏写了侧后方拍：骑车的人写了表情也不自动把车头转向镜头", () => {
  const pv = productView(shot4);
  const figs = [{ onProduct: true, action: "Leo坐在座椅上自己蹬脚踏，笑出声，回头看了一眼 Ryan" }];
  assert.equal(turnToFace(pv, true, figs), false);
  assert.equal(turnToFace(pv, false, figs), true);
  assert.equal(turnToFace(pv, false, [{ onProduct: true, action: "Leo坐在座椅上蹬脚踏" }]), false);
});

test("默认运镜是手持微晃；「推三轮车」不算推镜头", () => {
  assert.equal(autoLayout({ camera: "中景，从侧后方拍，手持跟拍", description: "Ryan 在后方轻轻推三轮车" }, 3).move?.kind, "handheld");
});
