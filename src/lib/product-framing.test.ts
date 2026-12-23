import assert from "node:assert/strict";
import { test } from "node:test";
import { project } from "@/lib/brain-camera";
import type { SetLayout } from "@/lib/production-repo";
import { lowerProductFrame, MAX_GROUND_PCT } from "@/lib/shorts-set";

test("auto framing puts the lowest wheel within 15% of the bottom without moving the camera", () => {
  for (const camera of [[0, 2, 1.1], [2, 0, 1.1], [0, -2, 1.1], [-1.4, -1.4, 1.1]] as const) {
    const layout: SetLayout = { lens: 35, camPos: [...camera], lookAt: [0, 0, 0.25], bike: [0, 0], bikeYaw: 0, aspect: 9 / 16, source: "test" };
    const wheelYs = (l: SetLayout) => [-0.32, 0.32].map((y) => project(l, [0, y, 0])![1]);
    const ground = (l: SetLayout) => 50 * (1 + Math.min(...wheelYs(l)));
    assert.ok(ground(layout) > MAX_GROUND_PCT);
    const fixed = lowerProductFrame(layout);
    assert.ok(ground(fixed) <= MAX_GROUND_PCT, `ground ${ground(fixed)} from ${camera}`);
    assert.ok(wheelYs(fixed).every((y) => y >= -1));
    assert.deepEqual(fixed.camPos, layout.camPos);
    assert.equal(lowerProductFrame(fixed), fixed);
  }
});
