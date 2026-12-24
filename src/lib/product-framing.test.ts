import assert from "node:assert/strict";
import { test } from "node:test";
import { BoxGeometry, PerspectiveCamera, Vector3 } from "three";
import { alignCameraStart, cameraPreset, sampleCamera, type CameraPose } from "./camera-path";
import type { SetLayout } from "./production-repo";
import { fitProductFraming, framingError, toThree, verticalFov, type FrameBox } from "./product-framing";

const aspect = 9 / 16;
const seed: SetLayout = { camPos: [0, -8, 1.5], lookAt: [0, 0, 0.2], lens: 26, source: "test", aspect };
const vertices = new BoxGeometry(1.2, 0.55, 0.35).getAttribute("position");
const points = Array.from({ length: vertices.count }, (_, i) =>
  new Vector3().fromBufferAttribute(vertices, i).applyAxisAngle(new Vector3(0, 1, 0), 0.25).add(new Vector3(0.3, 0.3, -0.2)));

function renderedBox(pose: CameraPose): FrameBox {
  const camera = new PerspectiveCamera(verticalFov(pose.lens, aspect), aspect, 0.03, 100);
  camera.position.copy(toThree(pose.camPos));
  camera.lookAt(toThree(pose.lookAt));
  camera.updateMatrixWorld();
  const pixels = points.map((p) => p.clone().project(camera));
  const xs = pixels.map((p) => (1 + p.x) / 2), ys = pixels.map((p) => (1 - p.y) / 2);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

test("fits a much larger, off-center first-frame product box using the rendered projection", () => {
  const target = renderedBox({ camPos: [0.35, -2.2, 0.9], lookAt: [-0.04, 0.2, 0.23], lens: 40 });
  const original = renderedBox(seed);
  assert.ok((target.right - target.left) > 3 * (original.right - original.left));
  const fit = fitProductFraming(points, seed, aspect, target);
  assert.ok(fit);
  const path = cameraPreset(seed, { kind: "rise", amount: 0.5 });
  const fitted = alignCameraStart(seed, path, fit, false);
  assert.ok(framingError(renderedBox(sampleCamera(fitted, fitted.cameraPath!, 0, 4, "framing", false)), target) < 0.02);
  assert.deepEqual(fitted.cameraPath!.keys.map((k) => k.time), path.keys.map((k) => k.time));
  const [start, end] = fitted.cameraPath!.keys;
  assert.ok(Math.abs((end.camPos[2] - start.camPos[2]) - (path.keys[1].camPos[2] - path.keys[0].camPos[2])) < 1e-9);
});

test("rejects an empty or reversed product selection", () => {
  assert.equal(fitProductFraming([], seed, aspect, { left: 0.1, top: 0.2, right: 0.9, bottom: 0.8 }), null);
  assert.equal(fitProductFraming(points, seed, aspect, { left: 0.9, top: 0.2, right: 0.1, bottom: 0.8 }), null);
});
