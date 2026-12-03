import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { barMaskPng, barPatchPlan, pasteBarPatch, PATCH_MAX_PIXELS } from "@/lib/bar-patch";

const runs: [number, number][][] = [
  [[0.315, 0.456], [0.559, 0.449], [0.393, 0.455]],
  [[0.593, 0.449], [0.3, 0.459], [0.403, 0.456]],
];

test("裁车把：包住两个握把，接头按 3D 放在横杆上，不超过 1 百万像素", () => {
  const p = barPatchPlan(1520, 2688, runs, 0.535, 0.372)!;
  const { box, size } = p;
  assert.ok(box.left < 0.3 * 1520 && box.left + box.width > 0.593 * 1520);
  assert.ok(box.top < 0.449 * 2688 && box.top + box.height > 0.459 * 2688);
  assert.ok(p.gripL[0] < p.joint[0] && p.joint[0] < p.gripR[0]);
  assert.ok(Math.abs((p.joint[0] - p.gripL[0]) / (p.gripR[0] - p.gripL[0]) - 0.535) < 0.01);
  assert.ok(size.width * size.height <= PATCH_MAX_PIXELS && size.width * size.height > 0.85 * PATCH_MAX_PIXELS);
  assert.equal(size.width % 16, 0);
  assert.equal(size.height % 16, 0);
  assert.ok(Math.abs(size.width / size.height - box.width / box.height) < 0.03);
  assert.equal(barPatchPlan(1520, 2688, [], 0.5), null);
  assert.equal(barPatchPlan(1520, 2688, runs, NaN), null);
});

test("遮罩：擦掉现在的接头和该接的地方，不碰两个握把", async () => {
  const p = barPatchPlan(1520, 2688, runs, 0.535, 0.372)!;
  const span = p.gripR[0] - p.gripL[0];
  const xAt = (t: number) => p.gripL[0] + span * t;
  const m = p.mask;
  assert.ok(m.x0 < xAt(0.372) && m.x1 > xAt(0.535));
  assert.ok(m.x0 > p.gripL[0] + 0.1 * span && m.x1 < p.gripR[0] - 0.1 * span);
  assert.ok(m.y0 < p.joint[1] && m.y1 > p.joint[1] && m.y1 < 1);
  const png = await barMaskPng(p);
  const meta = await sharp(png).metadata();
  assert.equal(meta.width, p.size.width);
  assert.equal(meta.height, p.size.height);
  const raw = await sharp(png).extractChannel(0).raw().toBuffer();
  const v = (x: number, y: number) => raw[Math.round(y * p.size.height) * p.size.width + Math.round(x * p.size.width)];
  assert.equal(v(p.joint[0], p.joint[1]), 255);
  assert.equal(v(p.gripL[0], p.gripL[1]), 0);
  assert.equal(v(p.gripR[0], p.gripR[1]), 0);
});

const solid = (width: number, height: number, c: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: c, g: c, b: c } } }).png().toBuffer();

test("贴回：框外像素不动，框中间换成新画的", async () => {
  const box = { left: 40, top: 100, width: 100, height: 50 };
  const out = await sharp(await pasteBarPatch(await solid(200, 300, 10), await solid(400, 200, 250), box)).removeAlpha().raw().toBuffer();
  const px = (x: number, y: number) => out[(y * 200 + x) * 3];
  assert.equal(px(5, 5), 10);
  assert.equal(px(39, 125), 10);
  assert.ok(px(90, 125) > 240);
  assert.equal(px(40, 125), 10);
});

test("贴回带遮罩：只换遮罩里的，框里遮罩外也不动", async () => {
  const box = { left: 40, top: 100, width: 100, height: 50 };
  const mask = { x0: 0.4, y0: 0.2, x1: 0.6, y1: 0.8 };
  const out = await sharp(await pasteBarPatch(await solid(200, 300, 10), await solid(400, 200, 250), box, mask)).removeAlpha().raw().toBuffer();
  const px = (x: number, y: number) => out[(y * 200 + x) * 3];
  assert.ok(px(90, 125) > 240);
  assert.equal(px(50, 125), 10);
  assert.equal(px(130, 125), 10);
  assert.equal(px(90, 102), 10);
});
