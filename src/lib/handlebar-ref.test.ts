import test from "node:test";
import assert from "node:assert/strict";
import { handlebarSource, handlebarRefText, T_BAR_RE } from "./shorts-set";

test("T 形车把：中文、英文资料都认得出", () => {
  assert.match("三个轮子；T 形车把，黑色把手", T_BAR_RE);
  assert.match("T-shaped handlebar with black grips", T_BAR_RE);
  assert.doesNotMatch("弯把手，黑色握把", T_BAR_RE);
});

test("车把裁图：正后方白底照优先，其次正前方，侧面和细节照不用", () => {
  const photos = [
    { angle: "02-side", kind: "product_photo" },
    { angle: "00-hero", kind: "product_photo" },
    { angle: "03-back", kind: "product_photo" },
    { angle: "背面", kind: "white_photo" },
    { angle: "08-front-basket", kind: "product_photo" },
  ];
  assert.deepEqual(handlebarSource(photos), { angle: "背面", kind: "white_photo", from: "behind" });
  assert.equal(handlebarSource([{ angle: "正面", kind: "product_photo" }])?.from, "front");
  assert.equal(handlebarSource([{ angle: "02-side" }, { angle: "04-seat" }]), null);
});

test("车把裁图说明：只照车把形状，方向照 3D", () => {
  const t = handlebarRefText("behind");
  assert.match(t, /straight behind/);
  assert.match(t, /stem meets the crossbar exactly at its middle/);
  assert.match(t, /comes from the 3D blocking/);
});
