import assert from "node:assert/strict";
import { test } from "node:test";
import { project } from "@/lib/brain-camera";
import type { SetLayout } from "@/lib/production-repo";
import { frameShot, lowerProductFrame, MAX_GROUND_PCT, productGroundBlock, productGroundPct, productPresentation, TARGET_GROUND_PCT } from "@/lib/shorts-set";

test("auto framing puts the lowest wheel within 15% of the bottom without moving the camera", () => {
  for (const camera of [[0, 2, 1.1], [2, 0, 1.1], [0, -2, 1.1], [-1.4, -1.4, 1.1]] as const) {
    const layout: SetLayout = { lens: 35, camPos: [...camera], lookAt: [0, 0, 0.25], bike: [0, 0], bikeYaw: 0, aspect: 9 / 16, source: "test" };
    const wheelYs = (l: SetLayout) => [-0.32, 0.32].map((y) => project(l, [0, y, 0])![1]);
    const ground = (l: SetLayout) => 50 * (1 + Math.min(...wheelYs(l)));
    assert.ok(ground(layout) > MAX_GROUND_PCT);
    const fixed = lowerProductFrame(layout);
    assert.ok(ground(fixed) <= TARGET_GROUND_PCT, `ground ${ground(fixed)} from ${camera}`);
    assert.equal(productGroundBlock(fixed, 0.8), "");
    assert.ok(wheelYs(fixed).every((y) => y >= -1));
    assert.deepEqual(fixed.camPos, layout.camPos);
    assert.equal(lowerProductFrame(fixed), fixed);
  }
});

test("the trial shot 1 camera is measured before generation and auto-framing leaves a margin", () => {
  const layout: SetLayout = {
    lens: 44, camPos: [-0.92, -1.11, 1.35], lookAt: [0, 0.2, 0.35],
    bike: [0, 0], bikeYaw: 0, bikeLift: 0, bikeGround: 0, bikePitch: 0, bikeRoll: 0,
    figure: true, figures: [{ id: "a1", kind: "child", pose: "sit", onProduct: false, dx: 0, dy: 0.406, yaw: -180, h: 0.9 }],
    aspect: 9 / 16, source: "trial shot 1",
  };
  const len = 0.8;
  assert.match(productGroundBlock(layout, len), /超过 15%/);
  assert.match(productGroundBlock({ ...layout, lookAt: [-2, -2, 1] }, len), /看不到车轮落点/);
  for (const fixed of [lowerProductFrame(layout, len, 0.51), { ...layout, ...frameShot(layout, 0, len, 0.51) }]) {
    const ground = productGroundPct(fixed, len);
    assert.ok(ground !== null && ground <= TARGET_GROUND_PCT, `ground: ${ground}`);
  }
});

test("full-product framing corrects a cropped or tiny product with measured dimensions", () => {
  for (const camera of [[0, 1.2, 0.9], [1.2, 0, 0.9], [0, -1.2, 0.9], [0.85, 0.85, 0.9]] as const) {
    const layout: SetLayout = { lens: 35, camPos: [...camera], lookAt: [0, 0, 0.95], bike: [0, 0], bikeYaw: 37, aspect: 9 / 16, source: "test" };
    assert.equal(productPresentation(layout, 0.95, 0.66, 0.52).safe, false);
    const framed = lowerProductFrame(layout, 0.95, 0.66, 0.52);
    assert.deepEqual(productPresentation(framed, 0.95, 0.66, 0.52), { safe: true, large: true });
    assert.ok(productGroundPct(framed, 0.95)! >= 4);
  }
  const distant: SetLayout = { lens: 35, camPos: [0, -2.8, 0.95], lookAt: [0, 0, 0.4], bike: [0, 0], aspect: 9 / 16, source: "test" };
  assert.equal(productPresentation(distant, 0.45, 0.42, 0.46).large, false);
  assert.deepEqual(productPresentation(lowerProductFrame(distant, 0.45, 0.42, 0.46), 0.45, 0.42, 0.46), { safe: true, large: true });
});
