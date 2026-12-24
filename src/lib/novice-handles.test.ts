import assert from "node:assert/strict";
import { test } from "node:test";
import { cameraPreset, cameraStart } from "./camera-path";
import { dragSceneObject } from "./novice-handles";
import { autoLayout, cleanLayout } from "./shorts-set";

const base = { ...autoLayout({ camera: "", description: "" }, 0), figures: [
  { id: "child", kind: "child", onProduct: false, pose: "stand", dx: 0.5, dy: 0, yaw: 0 },
] } as const;
const initial = { ...base, figures: [...base.figures] };
const delta = { x: 0.3, y: 0.2, across: 0.4, up: 0.25 };

test("novice product handles move, turn and lift independently of a standing person", () => {
  const moved = dragSceneObject(initial, "product", "move", delta);
  assert.deepEqual(moved.bike, [0.3, 0.2]);
  assert.deepEqual([moved.figures?.[0].dx, moved.figures?.[0].dy], [0.2, -0.2]);
  assert.equal(dragSceneObject(moved, "product", "turn", delta).bikeYaw, 54);
  assert.equal(cleanLayout(dragSceneObject(moved, "product", "height", delta))?.bikeLift, 0.25);
});

test("novice person handles move, turn and lift without moving the product; height survives storage cleaning", () => {
  const moved = dragSceneObject(initial, "figure:child", "move", delta);
  const turned = dragSceneObject(moved, "figure:child", "turn", delta);
  const lifted = cleanLayout(dragSceneObject(turned, "figure:child", "height", delta));
  assert.deepEqual(lifted?.bike, initial.bike);
  assert.deepEqual(lifted?.figures?.[0], { ...initial.figures[0], dx: 0.8, dy: 0.2, yaw: 54, lift: 0.25 });
  const riding = { ...initial, figures: [{ ...initial.figures[0], onProduct: true, pose: "ride" as const }] };
  assert.equal(dragSceneObject(riding, "figure:child", "move", delta).figures?.[0].onProduct, false);
});

test("six novice camera handles update the start and keep saved motion keys", () => {
  const l = { ...initial, cameraPath: cameraPreset(initial, { kind: "push", amount: 0.5 }) };
  for (const h of ["move", "turn", "height", "distance", "zoom", "aim"] as const) {
    const next = dragSceneObject(l, "camera", h, delta);
    const saved = cameraStart(cleanLayout(next)!, false);
    assert.deepEqual(saved.cameraPath?.keys.map((k) => k.time), l.cameraPath.keys.map((k) => k.time));
    assert.deepEqual(saved.camPos, next.camPos);
    assert.deepEqual(saved.lookAt, next.lookAt);
    assert.equal(saved.lens, next.lens);
    if (h === "zoom") assert.ok(saved.lens > l.lens);
    else if (h === "aim" || h === "turn") assert.notDeepEqual(saved.lookAt, l.lookAt);
    else assert.notDeepEqual(saved.camPos, l.camPos);
  }
});
