import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { barPatchPlan, pasteBarPatch } from "@/lib/bar-patch";

const runs: [number, number][][] = [
  [[0.315, 0.456], [0.559, 0.449], [0.393, 0.455]],
  [[0.593, 0.449], [0.3, 0.459], [0.403, 0.456]],
];

test("裁车把：包住两个握把，接头按 3D 放在横杆上，尺寸够 Seedream", () => {
  const p = barPatchPlan(1520, 2688, runs, 0.535)!;
  const { box, size } = p;
  assert.ok(box.left < 0.3 * 1520 && box.left + box.width > 0.593 * 1520);
  assert.ok(box.top < 0.449 * 2688 && box.top + box.height > 0.459 * 2688);
  assert.ok(p.gripL[0] < p.joint[0] && p.joint[0] < p.gripR[0]);
  assert.ok(Math.abs((p.joint[0] - p.gripL[0]) / (p.gripR[0] - p.gripL[0]) - 0.535) < 0.01);
  assert.ok(size.width * size.height >= 2560 * 1440 && size.width <= 4096 && size.height <= 4096);
  assert.equal(size.width % 16, 0);
  assert.ok(Math.abs(size.width / size.height - box.width / box.height) < 0.03);
  assert.equal(barPatchPlan(1520, 2688, [], 0.5), null);
  assert.equal(barPatchPlan(1520, 2688, runs, NaN), null);
});

test("贴回：框外像素不动，框中间换成新画的", async () => {
  const base = await sharp({ create: { width: 200, height: 300, channels: 3, background: { r: 10, g: 20, b: 30 } } }).png().toBuffer();
  const patch = await sharp({ create: { width: 400, height: 200, channels: 3, background: { r: 250, g: 250, b: 250 } } }).png().toBuffer();
  const box = { left: 40, top: 100, width: 100, height: 50 };
  const out = await sharp(await pasteBarPatch(base, patch, box)).removeAlpha().raw().toBuffer();
  const px = (x: number, y: number) => out[(y * 200 + x) * 3];
  assert.equal(px(5, 5), 10);
  assert.equal(px(39, 125), 10);
  assert.ok(px(90, 125) > 240);
});
