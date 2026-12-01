import { test } from "node:test";
import assert from "node:assert/strict";
import { measureRig } from "@/lib/rig-measure";

/** 实心长方块的点云（产品本地坐标：车头朝 -x，地面 y = 0） */
function box(out: number[], x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, n = 6) {
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) for (let k = 0; k <= n; k++) out.push(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * j) / n, z0 + ((z1 - z0) * k) / n);
}

test("三轮车座位量在座面上，不落到后面又宽又低的后筐底", () => {
  const p: number[] = [];
  box(p, -0.22, -0.19, 0.5, 0.545, -0.16, 0.16); // 车把
  box(p, -0.2, -0.18, 0.2, 0.5, -0.01, 0.01); // 立管
  box(p, -0.33, -0.25, 0, 0.36, -0.03, 0.03); // 前轮
  box(p, -0.05, 0.09, 0.26, 0.28, -0.09, 0.09); // 座面
  box(p, 0.11, 0.13, 0.28, 0.4, -0.08, 0.08); // 高靠背
  box(p, 0.15, 0.29, 0.15, 0.17, -0.2, 0.2); // 后筐底
  box(p, 0.15, 0.29, 0.17, 0.25, 0.19, 0.2); // 后筐边
  box(p, 0.15, 0.29, 0.17, 0.25, -0.2, -0.19);
  box(p, 0.22, 0.3, 0, 0.2, 0.19, 0.21); // 后轮
  box(p, 0.22, 0.3, 0, 0.2, -0.21, -0.19);
  const { rig, auto } = measureRig(p, "tricycle");
  assert.equal(auto, true);
  assert.ok(rig.seatBack > -0.06 && rig.seatBack < 0.1, `seatBack ${rig.seatBack}`);
  assert.ok(rig.seatY > 0.25, `seatY ${rig.seatY}`);
});
