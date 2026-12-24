import assert from "node:assert/strict";
import { test } from "node:test";
import { sampleCamera } from "./camera-path";
import { autoFrameNovice, frameNoviceLayout, noviceActionKeys, noviceActionOf, noviceCameraPreset, noviceProductDimensions, restNoviceBalanceBike } from "./novice-framing";
import { autoLayout, MAX_GROUND_PCT, MOVES, productGroundPct, productPresentation } from "./shorts-set";
import { KB002_RIG } from "./figures";
import { project } from "./brain-camera";
import { unsupportedBalanceBike } from "./stage-rules";
import { sampleMotion } from "./scene-motion";

test("the unedited novice camera frames generic products with the same dimensions used in the quote guard", () => {
  const initial = autoLayout({ camera: "全景，固定机位", description: "展示完整产品" }, 0);
  for (const size of [undefined, "6×4×3 cm", "100×30×40 cm", "300×140×180 cm"]) {
    const { length, height, width } = noviceProductDimensions(size);
    const fitted = frameNoviceLayout(initial, length, height, width);
    assert.deepEqual(productPresentation(fitted, length, height, width), { safe: true, large: true }, size);
    assert.deepEqual(fitted.bike, initial.bike);
    for (const { id: kind } of MOVES) {
      const path = noviceCameraPreset(fitted, { kind, amount: 0.5 }, length, height, width);
      for (let i = 0; i <= 16; i++) {
        const pose = sampleCamera(fitted, path, i / 16, 4, "", false, false);
        assert.deepEqual(productPresentation({ ...fitted, ...pose }, length, height, width), { safe: true, large: true }, `${size}: ${kind}, frame ${i}`);
      }
    }
  }
});

test("a solo balance bike rests on its side without bypassing the support or framing checks", () => {
  const initial = autoLayout({ camera: "全景，固定机位", description: "展示完整产品" }, 0);
  const { length, height, width } = noviceProductDimensions(undefined, { lengthCm: 80 }, KB002_RIG.gripY);
  const original = { ...initial, figures: [], bikeYaw: initial.bikeYaw ?? 0, bikePitch: 0, bikeRoll: 0, bikeLift: 0, bikeGround: 0 };
  assert.match(unsupportedBalanceBike(original, KB002_RIG, []), /没有支撑/);
  const fitted = frameNoviceLayout(restNoviceBalanceBike(original, width), length, height, width);
  assert.equal(unsupportedBalanceBike({ ...original, ...fitted, figures: [] }, KB002_RIG, []), "");
  assert.deepEqual(productPresentation(fitted, length, height, width), { safe: true, large: true });
});

test("one-click framing centers a product dragged away from the saved camera without moving the product or dropping path keys", () => {
  const initial = autoLayout({ camera: "全景，固定机位", description: "展示完整产品" }, 0);
  const saved = { ...initial, bike: [1.7, -0.8] as [number, number], cameraPath: noviceCameraPreset(initial, { kind: "push", amount: 0.5 }, 0.8, 0.6, 0.36) };
  const fitted = autoFrameNovice(saved, 0.8, 0.6, 0.36, [], false);
  assert.deepEqual(fitted.bike, saved.bike);
  assert.deepEqual(fitted.lookAt, [1.7, -0.8, 0.3]);
  assert.deepEqual(productPresentation(fitted), { safe: true, large: true });
  assert.deepEqual(fitted.cameraPath?.keys.map((key) => key.time), saved.cameraPath.keys.map((key) => key.time));
  assert.deepEqual(fitted.cameraPath?.keys[0].lookAt, fitted.lookAt);
});

test("one-click framing keeps a child and a complete, large product together", () => {
  const initial = autoLayout({ camera: "全景，固定机位", description: "展示完整产品" }, 0);
  const fitted = autoFrameNovice({ ...initial, figures: [{ id: "child", kind: "child", pose: "stand", onProduct: false, dx: 0.35, dy: 0, yaw: 0 }] }, 0.8, 0.6, 0.36);
  assert.deepEqual(productPresentation(fitted), { safe: true, large: true });
  assert.ok((productGroundPct(fitted) ?? Infinity) <= MAX_GROUND_PCT);
  for (const point of [[0.35, 0, 0], [0.35, 0, 0.95]] as const) {
    const p = project(fitted, [...point]);
    assert.ok(p && p.every((v) => Math.abs(v) <= 0.92));
  }
});

test("saved novice action tracks resolve to their dropdown option; expert tracks remain custom", () => {
  for (const action of ["still", "slide", "turn"] as const) assert.equal(noviceActionOf(noviceActionKeys(action)), action);
  const keys = noviceActionKeys("turn");
  keys[1].yaw = 45;
  assert.equal(noviceActionOf(keys), "custom");
});

test("every novice option gives a distinct sampled motion trajectory", () => {
  const times = [0, 0.25, 0.5, 0.75, 1];
  const actions = (["still", "slide", "turn"] as const).map((action) => {
    const keys = noviceActionKeys(action);
    return times.map((t) => sampleMotion(keys, t));
  });
  assert.equal(new Set(actions.map((trajectory) => JSON.stringify(trajectory))).size, 3);
  const dims = [0.8, 0.6, 0.36] as const;
  const layout = autoFrameNovice(autoLayout({ camera: "中景", description: "" }, 0), ...dims);
  const trajectories = MOVES.map(({ id: kind }) => {
    const path = noviceCameraPreset(layout, { kind, amount: kind === "static" ? 0 : 0.5 }, ...dims);
    return times.map((t) => sampleCamera(layout, path, t, 4, "shot", false));
  });
  assert.equal(new Set(trajectories.map((trajectory) => JSON.stringify(trajectory))).size, MOVES.length);
});
