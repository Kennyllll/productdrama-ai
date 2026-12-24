import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanSceneMotion, productProxySize, sampleMotion } from "./scene-motion";
import { cleanLayout } from "./shorts-set";

test("scene tracks are optional on old layouts and interpolate per subject on the camera timeline", () => {
  const base = { camPos: [0, -3, 1.3], lookAt: [0, 0, 1.1], lens: 26, aspect: 9 / 16 };
  const first = { time: 0, x: 0, y: 0, z: 0, yaw: 0 };
  const end = { time: 1, x: 2, y: -4, z: 1, yaw: 180 };
  const tracks = [{ target: "product", keys: [end, first] }, { target: "figure:child", keys: [first] }];
  assert.equal(cleanLayout(base)?.sceneMotion, undefined);
  const layout = cleanLayout({ ...base, sceneMotion: tracks });
  assert.deepEqual(layout?.sceneMotion?.[0].keys, [first, end]);
  assert.deepEqual(sampleMotion(layout?.sceneMotion?.[0].keys, 0.5), { x: 1, y: -2, z: 0.5, yaw: 90 });
  assert.deepEqual(sampleMotion(layout?.sceneMotion?.[1].keys, 0.5), first);
  assert.equal(cleanSceneMotion([tracks[0], tracks[0]]), undefined);
  assert.equal(cleanSceneMotion([{ target: "product", keys: [first, first] }]), undefined);
  assert.equal(cleanSceneMotion([{ target: "product", keys: [{ ...end, z: Infinity }] }]), undefined);
});

test("the box proxy uses product dimensions, not a fixed bike footprint", () => {
  assert.deepEqual(productProxySize("60 × 35 × 20 cm"), [0.6, 0.2, 0.35]);
  assert.deepEqual(productProxySize("500x250x100 mm"), [0.5, 0.1, 0.25]);
  assert.deepEqual(productProxySize(undefined, 120), [1.2, 1.2, 1.2]);
});
