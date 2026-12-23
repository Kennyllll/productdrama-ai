import { test } from "node:test";
import assert from "node:assert/strict";
import { KB002_RIG } from "@/lib/figures";
import { holdsGrip } from "@/lib/stage-rules";
import type { SetLayout } from "@/lib/production-repo";
import { normLayout } from "@/lib/auto-stage";
import { promptConflicts } from "@/lib/shorts-conflicts";

test("已保存的构图再次规范化：平衡车立着没人扶时让 Zoe 扶住车把", () => {
  const bad: SetLayout = {
    lens: 44,
    camPos: [0.4, -1.39, 1.35],
    lookAt: [-0.21, -0.07, 0.35],
    bike: [0, 0],
    bikeYaw: 180,
    bikeLift: 0,
    bikeGround: 0,
    bikePitch: 0,
    bikeRoll: 0,
    figure: true,
    figures: [{
      id: "a1",
      kind: "child",
      pose: "crouch",
      onProduct: false,
      dx: -0.69,
      dy: -0.23,
      yaw: 72,
      custom: { hip: [0, 0.45, 0], handL: [0, 0.51, 0.25], handR: [0, 0.51, 0.42], footL: [0.0594, 0.0405, 0.018], footR: [-0.0594, 0.0405, 0.018], lean: 0.12 },
      action: "Zoe想把车推到儿童房门外去，推了两下没推动，皱起脸有点着急",
      memberId: "zoe",
      h: 0.9,
    }],
    aspect: 0.5625,
    source: "x",
    move: { kind: "handheld", amount: 0.3 },
  };
  const result = normLayout(bad, { rig: KB002_RIG, items: [], members: [{ id: "zoe", name: "Zoe" }], len: 0.8 });
  const pose = {
    figures: result.layout.figures ?? [],
    bike: result.layout.bike,
    bikeYaw: result.layout.bikeYaw ?? 0,
    bikeLift: result.layout.bikeLift ?? 0,
    bikePitch: result.layout.bikePitch ?? 0,
    bikeRoll: result.layout.bikeRoll ?? 0,
    bikeGround: result.layout.bikeGround ?? 0,
  };
  assert.ok(holdsGrip(pose.figures[0], pose, KB002_RIG));
  assert.ok(result.notes.some((note) => note.includes("扶住车把")), result.notes.join("；"));
});

test("打开已保存的扶车镜头：旧构图手够不到，自动摆好的实时构图通过握把检查", () => {
  const layout: SetLayout = {
    lens: 34, camPos: [0.7, -2, 1.05], lookAt: [0, 0, 0.42], aspect: 0.5625, source: "local",
    bike: [0, 0], bikeYaw: 30,
    figures: [{ id: "adult", kind: "adult", pose: "stand", onProduct: false, dx: 1.5, dy: 0, yaw: 0, h: 1.68, action: "一只手扶住车把" }],
  };
  const checkGrip = (layout: SetLayout) => promptConflicts({ layout, description: "", framePrompt: "", motionPrompt: "" }, KB002_RIG)
    .some((issue) => issue.msg.includes("手没碰到车把"));
  assert.equal(checkGrip(layout), true);
  const result = normLayout(layout, { rig: KB002_RIG, items: [], members: [], len: 0.8 });
  assert.equal(checkGrip(result.layout), false);
});
