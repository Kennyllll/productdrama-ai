import { test } from "node:test";
import assert from "node:assert/strict";
import type { SceneItem } from "@/lib/shorts-scenes";
import { camProblems, checkCam, fitProduct, productSpan, productPts, project, type CamScene, dodgeProps, unstackCam } from "@/lib/brain-camera";

const item = (o: Partial<SceneItem>): SceneItem => ({ id: "i", type: "box", x: 0, y: 0, z: 0, yaw: 0, w: 1, d: 1, h: 1, rgb: [0.5, 0.5, 0.5], ...o });
const room = [
  item({ id: "f", type: "floor", w: 4, d: 4, h: 0.02 }),
  item({ id: "n", type: "wall", y: 2.05, w: 4.2, d: 0.1, h: 2.6 }),
  item({ id: "s", type: "wall", y: -2.05, w: 4.2, d: 0.1, h: 2.6 }),
  item({ id: "e", type: "wall", x: 2.05, w: 0.1, d: 4.2, h: 2.6 }),
  item({ id: "w", type: "wall", x: -2.05, w: 0.1, d: 4.2, h: 2.6 }),
];
const scene = (o: Partial<CamScene> = {}): CamScene => ({ bike: [0, 0], bikeYaw: 0, len: 0.8, h: 0.6, items: room, people: [], ...o });
const inside = (s: CamScene, c: NonNullable<ReturnType<typeof checkCam>["cam"]>) =>
  productPts(s).every((p) => {
    const q = project(c, p);
    return q && Math.abs(q[0]) <= 1 && Math.abs(q[1]) <= 1;
  });

test("机位投影：正前方在画面中心，东边的点在画面右边", () => {
  const c = { camPos: [0, -2, 1] as [number, number, number], lookAt: [0, 0, 1] as [number, number, number], lens: 28 };
  assert.deepEqual(project(c, [0, 0, 1])?.map((x) => Math.round(x * 100) / 100), [0, 0]);
  assert.ok((project(c, [0.5, 0, 1])?.[0] ?? 0) > 0);
  assert.equal(project(c, [0, -3, 1]), null);
});

test("大脑机位太近、产品被裁：程序自动往后拉到拍全", () => {
  const s = scene();
  const r = checkCam({ camPos: [0, -0.3, 0.8], lookAt: [0, 0, 0.3], lens: 50 }, s);
  assert.ok(r.cam);
  assert.ok(inside(s, r.cam!));
  assert.ok(r.fixes.some((f) => /往后拉/.test(f)));
});

test("大脑机位在墙外：挪回屋里", () => {
  const r = checkCam({ camPos: [0, -3, 1], lookAt: [0, 0, 0.3], lens: 24 }, scene());
  assert.ok(r.cam);
  assert.ok(r.cam!.camPos[1] > -2);
  assert.ok(r.fixes.some((f) => /墙外/.test(f)));
});

test("大脑机位穿进家具：不采用，写明原因", () => {
  const s = scene({ items: [...room, item({ id: "sofa", type: "sofa", x: 0, y: -1.5, w: 1.2, d: 0.8, h: 0.9 })] });
  const r = checkCam({ camPos: [0, -1.5, 0.5], lookAt: [0, 0, 0.3], lens: 24 }, s);
  assert.equal(r.cam, null);
  assert.ok(r.errors.length > 0);
});

test("焦段和高度超出范围：改成最接近的", () => {
  const r = checkCam({ camPos: [0, -1.6, 3], lookAt: [0, 0, 0.3], lens: 40 }, scene());
  assert.equal(r.cam?.lens, 35);
  assert.equal(r.cam?.camPos[2], 2.2);
});

test("3D 页机位检查：裁掉、太小、人挡住都报出来，并带写好的要求", () => {
  const s = scene({ people: [{ name: "Marcus", x: 0, y: -0.8, h: 1.8 }] });
  const msgs = (c: Parameters<typeof camProblems>[0], sc = s) => camProblems(c, sc).map((p) => p.msg);
  assert.ok(msgs({ camPos: [0, -0.7, 0.8], lookAt: [0, 0, 0.3], lens: 85 }, scene()).includes("产品被画面裁掉了"));
  assert.ok(msgs({ camPos: [0, -1.9, 1.3], lookAt: [0, 0, 0.3], lens: 18 }, scene()).includes("产品在画面里太小"));
  assert.ok(msgs({ camPos: [0, -1.9, 1.2], lookAt: [0, 0, 0.3], lens: 28 }).includes("Marcus 挡在镜头和产品中间"));
  assert.deepEqual(msgs({ camPos: [-1.1, -0.8, 1.0], lookAt: [0, 0, 0.3], lens: 35 }), []);
  assert.ok(camProblems({ camPos: [0, -2.5, 1.2], lookAt: [0, 0, 0.3], lens: 28 }, scene())[0].ask.includes("挪回屋里"));
});

test("产品太小：免费自动推近 / 换焦段，修完产品够大又完整入画", () => {
  const s = scene();
  const c = { camPos: [0, -1.9, 1.3] as [number, number, number], lookAt: [0, 0, 0.3] as [number, number, number], lens: 18 };
  const r = fitProduct(c, s);
  assert.ok(r);
  assert.ok((productSpan(r.cam, s) ?? 0) >= 0.5);
  assert.ok(inside(s, r.cam));
  assert.equal(r.cam.camPos[2], 1.3);
  assert.ok(!camProblems(r.cam, s).some((p) => p.small));
});

test("自动放大不会把站着拍的机位推到产品头顶（俯角不超过 30°）", () => {
  const s = scene({ items: [] });
  const r = fitProduct({ camPos: [2.5, -0.7, 1.5], lookAt: [0, 0, 0.35], lens: 24 }, s);
  assert.ok(r);
  const d = Math.hypot(r.cam.camPos[0] - 0, r.cam.camPos[1] - 0);
  assert.ok((1.5 - r.cam.lookAt[2]) / d <= Math.tan(Math.PI / 6) + 1e-6);
  assert.ok((productSpan(r.cam, s) ?? 0) >= 0.5);
});

test("特写拍到整个人：平台报出来，自动放大后产品占满画面", () => {
  const s = { bike: [0, 0] as [number, number], bikeYaw: 0, len: 0.8, h: 0.6, items: [], people: [{ name: "Daniel", x: 0.2, y: 0.6, h: 1.75 }], close: true };
  const c = { camPos: [0, -1.2, 1.3] as [number, number, number], lookAt: [0, 0, 0.4] as [number, number, number], lens: 28 };
  assert.ok(camProblems(c, s).some((p) => p.msg === "特写拍到了整个人" && p.small));
  assert.ok(!camProblems(c, { ...s, close: false }).some((p) => p.msg === "特写拍到了整个人"));
  const r = fitProduct(c, s);
  assert.ok(r && (productSpan(r.cam, s) ?? 0) > (productSpan(c, s) ?? 0));
  assert.ok(!camProblems(r!.cam, s).some((p) => /裁掉|特写/.test(p.msg)));
});

test("人离镜头比产品近得多、又在画面里：报「离镜头太近」；站在产品后面的人不报", () => {
  const s: CamScene = { bike: [0, 0], bikeYaw: 0, len: 0.8, h: 0.6, items: [], people: [{ id: "a", name: "Aiko", x: 0.15, y: -0.9, h: 1.7 }, { id: "d", name: "Daniel", x: 0.3, y: 0.8, h: 1.7 }] };
  const c = { camPos: [0, -1.6, 1.3] as [number, number, number], lookAt: [0, 0, 0.3] as [number, number, number], lens: 28 };
  const near = camProblems(c, s).filter((p) => p.near).map((p) => p.near);
  assert.deepEqual(near, ["a"]);
});

test("地上的玩具离镜头太近、在画面里：报挡在最前面；放在车后面不报", () => {
  const cam = { camPos: [0, -2, 1] as [number, number, number], lookAt: [0, 0, 0.3] as [number, number, number], lens: 28 };
  const near = camProblems(cam, scene({ items: [...room, item({ id: "toy", type: "toy", x: 0.1, y: -1.2, w: 0.35, d: 0.3, h: 0.3 })] }));
  assert.ok(near.some((p) => p.msg.includes("离镜头太近，挡在画面最前面")), near.map((p) => p.msg).join(" | "));
  const far = camProblems(cam, scene({ items: [...room, item({ id: "toy", type: "toy", x: -0.5, y: 0.6, w: 0.35, d: 0.3, h: 0.3 })] }));
  assert.ok(!far.some((p) => p.msg.includes("挡在画面最前面")), far.map((p) => p.msg).join(" | "));
});

test("道具挡镜头：机位绕产品转开，转完不再挡", () => {
  const cam = { camPos: [0, -2, 1] as [number, number, number], lookAt: [0, 0, 0.3] as [number, number, number], lens: 28 };
  const sc = scene({ items: [...room, item({ id: "toy", type: "toy", x: 0.1, y: -1.2, w: 0.35, d: 0.3, h: 0.3 })] });
  const r = dodgeProps(cam, sc);
  assert.ok(r);
  assert.ok(!camProblems(r.cam, sc).some((p) => p.msg.includes("挡在画面最前面")));
});

test("特写只拍到产品的一部分（中心在画面里）：不报「产品被画面裁掉了」，远景照报", () => {
  const c = { camPos: [-0.55, 0.55, 0.5] as [number, number, number], lookAt: [0, 0, 0.35] as [number, number, number], lens: 50 };
  const out = camProblems(c, scene()).map((p) => p.msg);
  assert.ok(out.includes("产品被画面裁掉了"));
  assert.ok(!camProblems(c, scene({ close: true })).some((p) => p.msg === "产品被画面裁掉了"));
});

test("自动放大不把画面里的人裁出去（TC003 #5：Emily 蹲在车旁，放大后只剩手和腿）", () => {
  const s: CamScene = { bike: [0, 0], bikeYaw: -154, len: 0.8, h: 0.6, items: [], people: [{ id: "e", name: "Emily", x: 0.76, y: 0, h: 1.66 }, { id: "l", name: "Leo", x: 0, y: 0, h: 0.95 }] };
  const c = { camPos: [-0.18, -1.08, 1.5] as [number, number, number], lookAt: [0, 0, 0.26] as [number, number, number], lens: 28 };
  const seen = (cam: typeof c, z: number) => {
    const q = project(cam, [0.76, 0, z]);
    return !!q && Math.abs(q[0]) <= 1 && Math.abs(q[1]) <= 1;
  };
  assert.ok(seen(c, 1.66 * 0.5));
  const r = fitProduct(c, s);
  if (r) {
    assert.ok(seen(r.cam, 1.66 * 0.5));
    assert.ok(inside(s, r.cam));
  }
  // 特写本来就只拍手和产品：照旧可以把人裁掉
  assert.ok(fitProduct(c, { ...s, close: true }));
});

test("要看表情的人头被裁掉：查得出来，自动拉远 / 换短焦段把头拍进来，产品完整（TC003 #6 两个大人只拍到腿）", async () => {
  const { camProblems, fitHeads, project } = await import("@/lib/brain-camera");
  const s: CamScene = {
    bike: [0, 0],
    bikeYaw: 180,
    len: 0.8,
    h: 0.6,
    items: [],
    people: [
      { id: "r", name: "Ryan", x: -0.55, y: 0.4, h: 1.8, face: true },
      { id: "e", name: "Emily", x: 0.55, y: 0.4, h: 1.66, face: true },
      { id: "l", name: "Leo", x: 0, y: 0, h: 0.95 }
    ]
  };
  const c = { camPos: [0, -1.6, 1.0] as [number, number, number], lookAt: [0, 0, 0.3] as [number, number, number], lens: 50 };
  assert.ok(camProblems(c, s).some((p) => p.heads));
  const r = fitHeads(c, s);
  assert.ok(r);
  for (const p of s.people.filter((x) => x.face)) {
    const q = project(r!.cam, [p.x, p.y, p.h * 0.92]);
    assert.ok(q && Math.abs(q[0]) <= 1 && Math.abs(q[1]) <= 1);
  }
  assert.ok(!camProblems(r!.cam, s).some((p) => p.heads));
  assert.ok(!camProblems(c, { ...s, close: true }).some((p) => p.heads));
});

test("从镜头看大人和车叠在一起：报出来，绕车转机位以后分开", () => {
  const s: CamScene = { bike: [0, 0], bikeYaw: 0, len: 0.8, h: 0.55, items: [], people: [{ name: "Maya", x: -0.6, y: 0, h: 1.68, adult: true }] };
  const c = { camPos: [2.5, 0, 1.2] as [number, number, number], lookAt: [0, 0, 0.5] as [number, number, number], lens: 24 };
  assert.ok(camProblems(c, s).some((p) => p.crowd));
  const d = unstackCam(c, s);
  assert.ok(d, "转得开");
  assert.ok(!camProblems(d!.cam, s).some((p) => p.crowd));
});
