import { test } from "node:test";
import assert from "node:assert/strict";
import type { SetLayout } from "@/lib/production-repo";
import { fitFigureActions, promptConflicts } from "@/lib/shorts-conflicts";
import { autoLayout, moveText, productView } from "@/lib/shorts-set";

const rear = (action: string): SetLayout =>
  ({ lens: 28, camPos: [0.68, -1.45, 1.5], lookAt: [0, 0, 0.27], bike: [0, 0], bikeYaw: 0, figure: true, aspect: 9 / 16, source: "", figures: [{ id: "f1", kind: "child", pose: "ride", onProduct: true, dx: 0, dy: 0, yaw: 0, action }] }) as SetLayout;

test("骑车的人写了表情、镜头在车后面：审核报出来，要把车头转向镜头", () => {
  assert.equal(productView(rear(""))?.kind, "rear34");
  const c = promptConflicts({ layout: rear("Leo一坐进去就咧嘴大笑，双手抓住车把"), description: "", framePrompt: "", motionPrompt: "" }, null);
  assert.ok(c.some((x) => x.msg.includes("拍不到") || x.msg.includes("只拍到后背")), JSON.stringify(c));
  const calm = promptConflicts({ layout: rear("Leo双手抓住车把往前骑"), description: "", framePrompt: "", motionPrompt: "" }, null);
  assert.ok(!calm.some((x) => x.msg.includes("只拍到后背")));
});

test("表情镜头一键摆好：车头朝镜头，不从背后拍", () => {
  for (let i = 0; i < 8; i++) {
    const v = productView(autoLayout({ camera: "中景", description: "Leo咧嘴大笑" }, i))?.kind;
    assert.ok(v === "head" || v === "front34" || v === "side", `${i}: ${v}`);
  }
});

test("首帧已坐好、运动提示词又写「放进座椅」：报出来，免得视频开头跳回没坐上", () => {
  const c = promptConflicts({ layout: rear("Leo抓住车把"), description: "", framePrompt: "", motionPrompt: "Ryan lowers Leo into the seat, Leo grabs the handlebars" }, null);
  assert.ok(c.some((x) => x.msg.includes("已经坐在车上")), JSON.stringify(c));
  const ok = promptConflicts({ layout: rear("Leo抓住车把"), description: "", framePrompt: "", motionPrompt: "Leo grabs the handlebars and laughs" }, null);
  assert.ok(!ok.some((x) => x.msg.includes("已经坐在车上")));
});

test("一键修复先改 3D：转车头、换蹲姿，动作文字不动；看着别人骑不算自己骑", () => {
  const l = autoLayout({ camera: "中景", description: "" }, 0);
  l.figures = [
    { id: "a1", kind: "adult", pose: "hold", dx: 0.6, dy: 0, yaw: 0, action: "Emily蹲在 Leo 旁边，指着前篮" },
    { id: "a2", kind: "child", pose: "ride", onProduct: true, dx: 0, dy: 0, yaw: 0, action: "Leo笑着往前骑了一小段" },
  ] as NonNullable<SetLayout["figures"]>;
  fitFigureActions(l, null);
  assert.equal(productView(l)?.kind, "front34");
  assert.equal(l.figures![0].pose, "crouch");
  assert.equal(l.figures![0].action, "Emily蹲在 Leo 旁边，指着前篮");
  assert.equal(l.figures![1].action, "Leo笑着往前骑了一小段");
  const w = autoLayout({ camera: "中景，正面", description: "" }, 0);
  w.figures = [{ id: "a1", kind: "adult", pose: "stand", dx: 0.8, dy: 0, yaw: 0, action: "Ryan站在门口，看着 Leo 骑着三轮车过来" }] as never;
  assert.equal(promptConflicts({ layout: w, description: "", framePrompt: "", motionPrompt: "" }, null).some((c) => /没在产品上/.test(c.msg)), false);
});

test("推车的人偶标「扶着」、臀部拉低成半蹲：动作写蹲不报；站直的照报", () => {
  const l = (hip?: number) =>
    ({ ...rear(""), figures: [{ id: "r", kind: "adult", pose: "hold", h: 1.83, dx: 0.2, dy: 0.5, yaw: 0, action: "Ryan蹲在三轮车后面扶着矮靠背", ...(hip ? { custom: { hip: [0, hip, 0] } } : {}) }] }) as SetLayout;
  const msg = (x: SetLayout) => promptConflicts({ layout: x, description: "", framePrompt: "", motionPrompt: "" }, null).map((c) => c.msg).join("|");
  assert.doesNotMatch(msg(l(0.49)), /不是蹲姿/);
  assert.match(msg(l()), /不是蹲姿/);
});

test("手持微晃：像 KB002 一样写手机拿在手里、有自然晃动；站在原地，不往前走、不变焦，不写三脚架", () => {
  const t = moveText({ ...rear(""), move: { kind: "handheld", amount: 0.5 } } as SetLayout);
  assert.match(t, /handheld phone/);
  assert.match(t, /hand shake/);
  assert.match(t, /never walk forward or zoom/);
  assert.doesNotMatch(t, /tripod|still|follow/i);
});

test("「嘴角翘起来」也算表情：镜头在车后面要报", () => {
  const c = promptConflicts({ layout: rear("Leo专心看着前轮和脚踏，嘴角翘起来"), description: "", framePrompt: "", motionPrompt: "" }, null);
  assert.ok(c.some((x) => x.msg.includes("只拍到后背")), JSON.stringify(c));
});

test("骑车的人滑向「站在那头的」家人：站的是别人，不报骑车的人站着", () => {
  const c = promptConflicts({ layout: rear("Leo骑着平衡车滑向站在车道另一头的 Emily，脸上露出开心的笑容"), description: "", framePrompt: "", motionPrompt: "" }, null);
  assert.ok(!c.some((x) => x.msg.includes("3D 里是坐在产品上")), JSON.stringify(c));
  const bad = promptConflicts({ layout: rear("Leo站在车旁边"), description: "", framePrompt: "", motionPrompt: "" }, null);
  assert.ok(bad.some((x) => x.msg.includes("3D 里是坐在产品上")), JSON.stringify(bad));
});
