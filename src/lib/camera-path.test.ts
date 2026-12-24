import assert from "node:assert/strict";
import { test } from "node:test";
import { alignCameraStart, cameraFrameCount, cameraFrameSize, cameraPreset, cameraStart, cleanCameraPath, rebaseCameraPath, restrictSelfie, sampleCamera, scaleCameraPose } from "./camera-path";
import type { SetLayout } from "./production-repo";
import { cleanLayout, moveText, MOVES } from "./shorts-set";

const base: SetLayout = { camPos: [0, -3, 1.3], lookAt: [0, 0, 1.1], lens: 26, aspect: 9 / 16, source: "test" };

test("composition alignment matches the saved first-frame camera without discarding path or handheld feel", () => {
  const path = cameraPreset(base, { kind: "rise", amount: 1 });
  const reference = { ...base, camPos: [2, -4, 1] as const, lookAt: [0.5, 0, 1] as const, lens: 36 };
  const camPos: SetLayout["camPos"] = [...reference.camPos];
  const lookAt: SetLayout["lookAt"] = [...reference.lookAt];
  const fitted = alignCameraStart(base, path, { camPos, lookAt, lens: reference.lens }, false);
  assert.deepEqual(sampleCamera(fitted, fitted.cameraPath!, 0, 4, "shot", false), { camPos, lookAt, lens: 36, roll: 0 });
  assert.deepEqual(fitted.cameraPath?.keys[1].camPos, [2, -4, 2.5]);
  assert.equal(fitted.cameraPath?.feel, path.feel);
  assert.notDeepEqual(sampleCamera(fitted, fitted.cameraPath!, 0.3, 4, "shot", false), sampleCamera(fitted, fitted.cameraPath!, 0.3, 4, "shot", false, false));
});

test("all presets have editable keys; orbit follows an arc rather than an end-to-end chord", () => {
  for (const { id } of MOVES) assert.ok(cameraPreset(base, { kind: id, amount: 0.5 }).keys.length);
  const path = cameraPreset(base, { kind: "orbitR", amount: 1 });
  for (const time of [0, 0.25, 0.5, 0.75, 1]) {
    const pose = sampleCamera(base, path, time, 3, "shot", false, false);
    assert.ok(Math.abs(Math.hypot(pose.camPos[0], pose.camPos[1]) - 3) < 1e-8);
  }
});

test("camera eases into motion, overshoots slightly at high feel, and lands exactly on the keyed pose", () => {
  const path = { ...cameraPreset(base, { kind: "push", amount: 0.5 }), feel: 1 };
  path.keys[1].lens = 52;
  const at = (t: number) => sampleCamera(base, path, t, 3, "shot", false, false);
  assert.deepEqual(at(0).camPos, base.camPos);
  assert.ok(at(0.1).camPos[1] - base.camPos[1] < 0.09);
  assert.ok(at(0.99).camPos[1] > at(1).camPos[1]);
  assert.equal(at(1).lens, 52);
  assert.deepEqual(at(1).camPos, path.keys[1].camPos);
});

test("the same shot and time reproduce handheld position, aim and roll; tripod has no shake", () => {
  const path = cameraPreset(base, { kind: "handheld", amount: 0.8 });
  const at = (t: number, seed = "shot") => sampleCamera(base, path, t, 2.5, seed, false);
  assert.deepEqual(at(0.3), at(0.3));
  assert.notDeepEqual(at(0.3), at(0.3, "other-shot"));
  assert.notEqual(at(0.3).roll, at(0.7).roll);
  assert.deepEqual(sampleCamera(base, { ...path, feel: 0 }, 0.3, 2.5, "shot", false), { camPos: base.camPos, lookAt: base.lookAt, lens: 26, roll: 0 });
});

test("selfie limits camera movement to the person, including procedural shake", () => {
  const self: SetLayout = { ...base, figures: [{ id: "self", kind: "adult", pose: "stand", onProduct: false, dx: 0, dy: 0, yaw: 0 }] };
  const path = { ...cameraPreset(self, { kind: "pull", amount: 1 }), feel: 1 };
  for (let i = 0; i <= 20; i++) {
    const pose = sampleCamera(self, path, i / 20, 3, "selfie", true);
    assert.ok(Math.hypot(pose.camPos[0], pose.camPos[1]) <= 0.75);
    const checked = restrictSelfie(pose, self, true);
    assert.ok(checked.camPos.every((n, axis) => Math.abs(n - pose.camPos[axis]) < 1e-9));
  }
});

test("a direct-address shot keeps its mounted starting pose throughout an old moving path", () => {
  const path = cameraPreset(base, { kind: "orbitR", amount: 1 });
  const mounted = cameraStart({ ...base, cameraPath: path }, true);
  for (const time of [0, 0.25, 0.5, 1]) {
    assert.deepEqual(sampleCamera(mounted, mounted.cameraPath!, time, 4, "mounted", false), { camPos: base.camPos, lookAt: base.lookAt, lens: base.lens, roll: 0 });
  }
});

test("layout cleaning preserves validated paths and aspect; prompts use actual path not the preset label", () => {
  const path = cameraPreset(base, { kind: "push", amount: 0.5 });
  const legacy = { ...base, move: { kind: "pull", amount: 0.5 } as const };
  const changed = { ...legacy, aspect: 16 / 9, cameraPath: { ...path, keys: [...path.keys].reverse() } };
  const cleaned = cleanLayout(changed)!;
  assert.deepEqual(cleaned.cameraPath, path);
  assert.equal(cleaned.aspect, 16 / 9);
  assert.match(moveText(legacy), /pull-back/);
  assert.match(moveText(cleaned), /push in moderately/);
  assert.deepEqual(cameraStart({ ...cleaned, camPos: [10, 10, 10] }, false).camPos, base.camPos);
  assert.equal(cleanCameraPath({ ...path, keys: [path.keys[0], path.keys[0]] }), undefined);
  assert.equal(cleanLayout({ ...base, cameraPath: { ...path, feel: NaN } }), null);
  assert.deepEqual(cameraFrameSize(16 / 9), { width: 864, height: 486 });
  assert.deepEqual(cameraFrameSize(9 / 16), { width: 486, height: 864 });
  assert.equal(cameraFrameCount(3), 72);
});

test("a new hook starting pose and a scaled product preserve the keyed move", () => {
  const cameraPath = cameraPreset(base, { kind: "rise", amount: 1 });
  const moved: SetLayout = { ...base, camPos: [1, -5, 1], lens: 32 };
  const next = rebaseCameraPath(moved, { ...base, cameraPath }, false);
  assert.deepEqual(next.camPos, moved.camPos);
  assert.deepEqual(next.cameraPath?.keys[1].camPos, [1, -5, 2.5]);
  assert.equal(next.cameraPath?.keys[1].lens, 32);
  assert.deepEqual(scaleCameraPose(cameraPath.keys[0], 2), { ...cameraPath.keys[0], camPos: [0, -6, 2.6], lookAt: [0, 0, 2.2] });
});
