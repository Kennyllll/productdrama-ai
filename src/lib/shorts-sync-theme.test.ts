import { test } from "node:test";
import assert from "node:assert/strict";
import type { ShortShot } from "@/lib/shorts";
import { basisOf, shotChecks } from "@/lib/shorts-sync";
import { autoLayout } from "@/lib/shorts-set";

const shot = (description: string, theme: string) =>
  ({ description, camera: "", productNote: "", framePrompt: "", motionPrompt: "", operator: "", layout: null, scene: { id: "s", v: 1, theme } }) as unknown as ShortShot;

test("还没摆 3D 也查节日：无节日的视频写了圣诞树要报", () => {
  const s = shot("爸爸拿着手机，圣诞树下有一辆三轮车", "none");
  assert.deepEqual(shotChecks(s, basisOf(s, null)), ["节日是「无节日」，文字或字幕里还写着圣诞：删掉这几个词"]);
});

test("字幕里写 Santa 也算节日", () => {
  const s = { ...shot("客厅里有一辆三轮车", "none"), caption: "POV: Santa dropped this off early" } as ShortShot;
  assert.deepEqual(shotChecks(s, basisOf(s, null)), ["节日是「无节日」，文字或字幕里还写着圣诞：删掉这几个词"]);
});

test("自动摆位按拍摄者姿势定机位高度", () => {
  assert.equal(autoLayout({ camera: "", description: "客厅", operator: "" }, 0).camPos[2], 1.35);
  assert.equal(autoLayout({ camera: "", description: "客厅", operator: "crouch" }, 0).camPos[2], 0.75);
});

test("还没摆 3D：节日对得上不报", () => {
  const s = shot("Christmas morning, a tricycle under the tree", "christmas");
  assert.deepEqual(shotChecks(s, basisOf(s, null)), []);
});

test("节日是生日、文字写圣诞：报写错，并按视频的节日查（不按场地旧版本）", () => {
  const s = shot("Santa leaves a scooter under the tree", "none");
  const got = shotChecks(s, basisOf(s, { name: "客厅", outdoor: false, theme: "birthday" }));
  assert.ok(got.some((x) => x.includes("写的却是圣诞：换成生日")), got.join(" | "));
  assert.ok(got.some((x) => x.includes("都没提到")), got.join(" | "));
});

test("换到客厅、文字还写街道 / 死胡同：报场地对不上", () => {
  const s = shot("Leo骑着平衡车在死胡同街道上滑行", "none");
  const got = shotChecks(s, basisOf(s, { name: "客厅", outdoor: false }));
  assert.ok(got.some((x) => x.includes("室内") && x.includes("死胡同")), got.join(" | "));
});

test("换到公园、文字还写沙发：报场地对不上", () => {
  const s = shot("Kai坐在沙发旁边拆礼物", "none");
  const got = shotChecks(s, basisOf(s, { name: "公园小路", outdoor: true }));
  assert.ok(got.some((x) => x.includes("室外") && x.includes("沙发")), got.join(" | "));
});

test("画面里的人蹲着不算蹲着拍；机位栏写蹲着拍才报", () => {
  const s = { ...shot("Emily 蹲在 Leo 旁边", "none"), framePrompt: "Emily (mom) crouching next to Leo on a tricycle, natural light", layout: autoLayout({ camera: "中景", description: "" }, 0) } as ShortShot;
  assert.equal(shotChecks(s, basisOf(s, null)).some((x) => x.includes("像站着拍")), false);
  const t = { ...s, camera: "中景，蹲着拍" } as ShortShot;
  assert.equal(shotChecks(t, basisOf(t, null)).some((x) => x.includes("像站着拍")), true);
});

test("文字写「车尾正对镜头」不算车头正对；3D 是车尾时不报", () => {
  const l = { ...autoLayout({ camera: "", description: "" }, 0), bike: [0, 0] as [number, number], bikeYaw: 0, camPos: [0, -1.1, 0.35] as [number, number, number], lookAt: [0, 0, 0.27] as [number, number, number] };
  const s = { ...shot("镜头在三轮车正后方，车尾正对镜头", "none"), camera: "蹲在三轮车正后方拍，车尾正对镜头", layout: l } as ShortShot;
  assert.equal(shotChecks(s, basisOf(s, null)).some((x) => x.includes("车头正对镜头")), false);
  const t = { ...s, camera: "三轮车正对镜头" } as ShortShot;
  assert.equal(shotChecks(t, basisOf(t, null)).some((x) => x.includes("车头正对镜头")), true);
});
