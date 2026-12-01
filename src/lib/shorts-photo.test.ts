import assert from "node:assert/strict";
import test from "node:test";
import { nearestPhoto, productView } from "./shorts-set";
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
