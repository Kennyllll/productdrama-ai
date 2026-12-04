import { test } from "node:test";
import assert from "node:assert/strict";
import type { SetLayout } from "@/lib/production-repo";
import { KB002_RIG } from "@/lib/figures";
import { handlebarOnScreen } from "@/lib/shorts-blocking";
import { gripsHeld, handIssue, handlebarIssue, jointAlong } from "@/lib/handlebar-measure";

const lay = (camPos: [number, number, number]): SetLayout => ({ lens: 26, camPos, lookAt: [0, 0, 0.4], bike: [0, 0], bikeYaw: 0, aspect: 9 / 16, source: "test" });

test("立管接头位置：按横杆从左到右量，握把先后顺序不影响", () => {
  assert.ok(Math.abs(jointAlong([0.2, 0.5], [0.8, 0.5], [0.5, 0.48], 9 / 16) - 0.5) < 1e-9);
  assert.ok(Math.abs(jointAlong([0.8, 0.5], [0.2, 0.5], [0.35, 0.5], 9 / 16) - 0.25) < 1e-9);
});

test("3D 算立管接头：镜头正对车头或车尾时在正中间，斜着拍时偏向远端", () => {
  for (const cam of [[0, -3, 1], [0, 3, 1]] as [number, number, number][]) {
    const p = handlebarOnScreen(lay(cam), KB002_RIG)!;
    assert.ok(Math.abs(p.a[0] - p.b[0]) > 0.05);
    assert.ok(Math.abs(jointAlong(p.a, p.b, p.mid, 9 / 16) - 0.5) < 0.01);
  }
  const p = handlebarOnScreen(lay([1.5, -1.5, 0.5]), KB002_RIG)!;
  const t = jointAlong(p.a, p.b, p.mid, 9 / 16);
  assert.ok(t > 0 && t < 1 && Math.abs(t - 0.5) > 0.01);
  assert.equal(handlebarOnScreen({ ...lay([0, -3, 1]), bike: undefined }, KB002_RIG), null);
});

test("偏差超过横杆 10% 才判错", () => {
  assert.equal(handlebarIssue(0.55, 0.5), null);
  assert.match(handlebarIssue(0.55, 0.39) ?? "", /约 55%.*约 39%/);
});

test("手握握把：拳头比握把内侧端更靠中间就算没握住（TC003 #1 正后方首帧：右手握在白横杆上）", () => {
  const a: [number, number] = [0.32, 0.376];
  const b: [number, number] = [0.656, 0.374];
  const inner: [number, number][] = [[0.36, 0.376], [0.635, 0.374]];
  const held = gripsHeld(a, b, inner, [[0.37, 0.37], [0.6, 0.37]], 720 / 1273);
  assert.deepEqual(held, [true, false]);
  assert.match(handIssue(2, held) ?? "", /画面右边的握把空着/);
  assert.deepEqual(gripsHeld(b, a, [...inner].reverse(), [[0.65, 0.37], [0.33, 0.37]], 720 / 1273), [true, true], "标反了左右也认");
  assert.equal(handIssue(2, [true, true]), null);
  assert.equal(handIssue(1, [false, true]), null);
  assert.match(handIssue(1, [false, false]) ?? "", /两个握把都空着/);
  assert.equal(handIssue(0, [false, false]), null);
  assert.match(handIssue(2, gripsHeld(a, b, inner, [null, null], 720 / 1273)) ?? "", /两个握把都空着/);
});

test("量过车把且在误差内：看图 AI 说立管没接正中、横杆歪的不算，其他问题照报", async () => {
  const { dropBarClaims } = await import("@/lib/handlebar-measure");
  assert.deepEqual(dropBarClaims(["立管未接在横杆正中，左右两段明显不等长，且横杆角度与灰模不一致。", "最低车轮以下的地面约占画面 33%，空地过多。"]), ["最低车轮以下的地面约占画面 33%，空地过多。"]);
});
