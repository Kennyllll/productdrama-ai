import assert from "node:assert/strict";
import { test } from "node:test";
import { normLayout } from "@/lib/auto-stage";
import { KB002_RIG } from "@/lib/figures";
import type { SetLayout } from "@/lib/production-repo";
import { short3dSave } from "@/lib/short-3d-save";

const balanceBikeShot: SetLayout = {
  lens: 44, camPos: [-0.92, -1.11, 1.35], lookAt: [0, 0.2, 0.35],
  bike: [0, 0], bikeYaw: 0, bikeLift: 0, bikeGround: 0, bikePitch: 0, bikeRoll: 0,
  figure: true, aspect: 0.5625, source: "按分镜自动摆的起始机位", move: { kind: "handheld", amount: 0.3 },
  figures: [{
    id: "a1", kind: "child", pose: "sit", onProduct: false, dx: 0, dy: 0.406, yaw: -180, h: 0.9,
    custom: {
      hip: [0, 0.405, 0], handL: [0.17, 0.51, 0.266], handR: [-0.17, 0.51, 0.266],
      footL: [0.0594, 0.0405, 0.018], footR: [-0.0594, 0.0405, 0.018], lean: 0.12,
    },
    action: "小孩坐在组装好的平衡车座椅上，双手握在车把两端，双脚撑地",
  }],
};

test("平衡车草稿：先存自动摆位和构图，再存同角度产品图", async () => {
  const { layout } = normLayout(balanceBikeShot, { rig: KB002_RIG, items: [], members: [], len: 0.8 });
  const writes: string[] = [];
  const r = await short3dSave({
    layout: async () => {
      assert.notDeepEqual(layout.figures, balanceBikeShot.figures);
      assert.deepEqual(layout.bike, balanceBikeShot.bike);
      writes.push("layout");
      return {};
    },
    composition: async () => { writes.push("composition"); return {}; },
    angle: async () => { writes.push("angle"); return {}; },
  });
  assert.deepEqual(r, {});
  assert.deepEqual(writes, ["layout", "composition", "angle"]);
});

test("机位或截图保存失败时，说明失败的是哪一步，并且不再继续保存", async () => {
  const ok = async () => ({});
  const notReached = async () => assert.fail("不应继续保存");
  assert.deepEqual(await short3dSave({
    layout: async () => ({ error: "布景数据不完整" }),
    composition: notReached,
    angle: notReached,
  }), { error: "机位没存上：布景数据不完整" });
  assert.match((await short3dSave({
    layout: ok,
    composition: async () => { throw new Error("Failed to fetch"); },
    angle: notReached,
  })).error ?? "", /机位已保存，但 3D 构图没存上.*请重试/);
  assert.deepEqual(await short3dSave({
    layout: ok, composition: ok, angle: async () => ({ error: "产品参考图是空白的" }),
  }), { error: "3D 构图已保存，但同角度产品图没存上：产品参考图是空白的" });
  assert.deepEqual(await short3dSave({ layout: ok, composition: ok }), {});
});
