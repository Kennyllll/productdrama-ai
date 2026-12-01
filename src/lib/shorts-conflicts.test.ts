import { test } from "node:test";
import assert from "node:assert/strict";
import type { SetLayout } from "@/lib/production-repo";
import { promptConflicts } from "@/lib/shorts-conflicts";
import { autoLayout, productView } from "@/lib/shorts-set";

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
