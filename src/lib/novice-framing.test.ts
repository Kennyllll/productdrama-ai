import assert from "node:assert/strict";
import { test } from "node:test";
import { sampleCamera } from "./camera-path";
import { frameNoviceLayout, noviceCameraPreset, noviceProductDimensions, restNoviceBalanceBike } from "./novice-framing";
import { autoLayout, MOVES, productPresentation } from "./shorts-set";
import { KB002_RIG } from "./figures";
import { unsupportedBalanceBike } from "./stage-rules";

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
