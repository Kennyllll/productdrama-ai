import { test } from "node:test";
import { blockingText } from "./shorts-blocking";
import assert from "node:assert/strict";
import { estimateRig, KB002_RIG, type FigureSpec } from "@/lib/figures";
import type { SceneItem } from "@/lib/shorts-scenes";
import { handContacts } from "@/lib/shorts-blocking";
import { unsupportedBalanceBike, gripCount, gripHandlebar, touchSeat } from "@/lib/stage-rules";
import { attachCarried, carryBlock, carryHand, castTextIssues, freeSpot, isStructure, isUpright, itemAt, holdsGrip, itemLabel, needsHolder, needsPusher, normalizeStage, relSpot, rideBlock, roomBox, stageRuleIssues, stageTextNotes, viewScore, wallBetween, type StagePose } from "@/lib/stage-rules";

const fig = (o: Partial<FigureSpec> = {}): FigureSpec => ({ id: "f1", kind: "child", pose: "stand", onProduct: false, dx: 1, dy: 0, yaw: 0, ...o });
const doc = (figures: FigureSpec[], o: Partial<StagePose> = {}): StagePose => ({ figures, bike: [0, 0], bikeYaw: 0, bikeLift: 0, bikePitch: 0, bikeRoll: 0, bikeGround: 0, ...o });
const item = (o: Partial<SceneItem>): SceneItem => ({ id: "i", type: "box", x: 0, y: 0, z: 0, yaw: 0, w: 1, d: 1, h: 1, rgb: [0.5, 0.5, 0.5], ...o });

test("平衡车生成前拒绝无支撑、悬空和只写了扶车的构图", () => {
  const rig = KB002_RIG;
  assert.match(unsupportedBalanceBike(doc([]), rig, []), /没有支撑/);
  assert.match(unsupportedBalanceBike(doc([fig({ action: "扶住车把" })]), rig, []), /没有支撑/);
  assert.match(unsupportedBalanceBike(doc([], { bikeLift: 0.4 }), rig, []), /没有支撑/);
  const tipped = doc([], { bikeRoll: 18 });
  const wall = item({ type: "wall", x: -0.3, w: 0.1 });
  assert.match(unsupportedBalanceBike(tipped, rig, [item({ ...wall, x: 2 })]), /没有支撑/);
  assert.equal(unsupportedBalanceBike(tipped, rig, [wall]), "");
});

test("平衡车可骑、握车把、扶车座、手提或放倒", () => {
  const rig = KB002_RIG;
  const holder = fig();
  const standing = doc([holder]);
  for (const supported of [
    doc([fig({ onProduct: true, pose: "ride" })]),
    doc([gripHandlebar(standing, holder, rig, false)]),
    doc([touchSeat(standing, holder, rig)]),
    doc([fig({ pose: "carry" })], { bikeLift: 0.4 }),
    doc([], { bikeRoll: 90 }),
    doc([], { bike: undefined }),
  ]) assert.equal(unsupportedBalanceBike(supported, rig, []), "");
});

test("目标点对上但手臂够不到时不算扶住，自动摆位为高矮人偶找到可达的握把", () => {
  const rig = KB002_RIG;
  const d = doc([fig({ h: 0.86, action: "双手握车把" })], { bikeYaw: 33 });
  const posed = gripHandlebar(d, d.figures[0], rig, true, [-1, -2]);
  assert.equal(gripCount(posed, d, rig), 2);
  const tooLow = { ...posed, custom: { ...posed.custom, hip: [0, 0.05, 0] as [number, number, number] } };
  assert.equal(gripCount(tooLow, d, rig), 0);
  for (const cam of [[1, -2], [-1, 2]] as [number, number][]) {
    const adult = fig({ kind: "adult", h: 1.83, action: "一只手扶着车把" });
    assert.equal(gripCount(gripHandlebar(d, adult, rig, false, cam), d, rig), 1);
  }
});

test("车上已有人：别人的「骑」点不了，并说出是谁", () => {
  const d = doc([fig({ id: "a", onProduct: true, pose: "ride" }), fig({ id: "b" })]);
  assert.match(rideBlock(d, d.figures[1]), /人偶1.*只有 1 个座位/);
  assert.equal(rideBlock(d, d.figures[0]), "");
  assert.match(rideBlock(doc([fig()], { bikeRoll: 90 }), fig()), /不是立着/);
  assert.match(rideBlock({ ...d, bike: undefined }, d.figures[1]), /没有产品/);
});

test("多人骑同一辆车：只留第一个，其余自动下车站到车旁", () => {
  const d = doc([fig({ id: "a", onProduct: true, pose: "ride" }), fig({ id: "b", onProduct: true, pose: "ride" })]);
  const { doc: n, notes } = normalizeStage(d, KB002_RIG);
  assert.equal(n.figures.filter((f) => f.onProduct).length, 1);
  assert.equal(n.figures[0].onProduct, true);
  assert.equal(n.figures[1].pose, "stand");
  assert.ok(Math.hypot(n.figures[1].dx, n.figures[1].dy) >= 0.7);
  assert.match(notes.join(), /人偶2.*已下车/);
});

test("车侧躺 / 竖起 / 提起：骑车的人自动下车", () => {
  for (const o of [{ bikeRoll: 90 }, { bikePitch: 80 }, { bikeLift: 0.45 }]) {
    const d = doc([fig({ onProduct: true, pose: "ride" })], o);
    assert.equal(isUpright(d), false);
    const { doc: n, notes } = normalizeStage(d, KB002_RIG);
    assert.equal(n.figures[0].onProduct, false, JSON.stringify(o));
    assert.match(notes.join(), /车不是立着的/);
  }
  assert.deepEqual(normalizeStage(doc([fig({ onProduct: true, pose: "ride" })]), KB002_RIG).notes, []);
});

test("单手提 / 双手抱：车挂到手上，人不动，车离地", () => {
  for (const pose of ["carry", "hug"] as const)
    for (const yaw of [0, 90, -135]) {
      const d = doc([fig({ pose, dx: 1.2, dy: -0.5, yaw })]);
      const P = [1.2, -0.5];
      const n = attachCarried(d, KB002_RIG);
      const f = n.figures[0];
      assert.ok(Math.abs(n.bike![0] + f.dx - P[0]) < 0.002 && Math.abs(n.bike![1] + f.dy - P[1]) < 0.002, "人原地不动");
      assert.ok(n.bikeLift > 0.02, `${pose} 车离地`);
      // 握点（座位）在手的位置
      const [hx, , hz] = carryHand(f, KB002_RIG);
      const th = Math.PI - (yaw * Math.PI) / 180;
      const hand = [P[0] + hx * Math.cos(th) + hz * Math.sin(th), P[1] - (-hx * Math.sin(th) + hz * Math.cos(th))];
      const phi = ((n.bikeYaw - 90) * Math.PI) / 180;
      const seat = [n.bike![0] + KB002_RIG.seatBack * Math.cos(phi), n.bike![1] + KB002_RIG.seatBack * Math.sin(phi)];
      assert.ok(Math.hypot(hand[0] - seat[0], hand[1] - seat[1]) < 0.005, `${pose} yaw=${yaw}`);
    }
});

test("有人拿车时：别人不能骑，也不能再拿", () => {
  const d = doc([fig({ id: "a", pose: "carry" }), fig({ id: "b" })]);
  assert.match(rideBlock(d, d.figures[1]), /手上/);
  assert.match(carryBlock(d, d.figures[1]), /已经在人偶1·小孩手上/);
  const two = normalizeStage(doc([fig({ id: "a", pose: "carry" }), fig({ id: "b", pose: "hug" })]), KB002_RIG);
  assert.equal(two.doc.figures[1].pose, "stand");
});

test("车悬空没人拿：提醒；有人拿：不提醒", () => {
  assert.match(stageRuleIssues(doc([fig()], { bikeLift: 0.45 })).join(), /悬空 0\.45 米，没有人拿着/);
  const held = attachCarried(doc([fig({ pose: "carry" })]), KB002_RIG);
  assert.doesNotMatch(stageRuleIssues(held).join(), /悬空/);
  assert.match(stageRuleIssues(doc([fig({ memberId: "m1" })]), [], "m1").join(), /拿手机/);
});

test("新人偶：避开家具、在房间里、面向产品", () => {
  const items = [item({ id: "fl", w: 6, d: 6, h: 0.02 }), item({ id: "sofa", type: "sofa", x: 1, y: 0, w: 1.2, d: 1.2, h: 0.8 })];
  const s = freeSpot(doc([]), items, [0, -3]);
  assert.ok(!(Math.abs(s.dx - 1) < 0.85 && Math.abs(s.dy) < 0.85), "不在沙发里");
  // 朝向：yaw 0 = 面朝地图 +y，90 = 面朝 +x；面向产品 = 朝 (-dx, -dy)
  const f = [Math.sin((s.yaw * Math.PI) / 180), Math.cos((s.yaw * Math.PI) / 180)];
  const want = [-s.dx / Math.hypot(s.dx, s.dy), -s.dy / Math.hypot(s.dx, s.dy)];
  assert.ok(Math.hypot(f[0] - want[0], f[1] - want[1]) < 0.01, JSON.stringify(s));
});

test("场地：墙 / 地板锁住；旧版灰盒按尺寸改名", () => {
  const floor = item({ id: "fl", w: 6, d: 5, h: 0.02 });
  const back = item({ id: "bw", y: 2.5, w: 6, d: 0.1, h: 2.6 });
  const left = item({ id: "lw", x: -3, w: 0.1, d: 5, h: 2.6 });
  const table = item({ id: "t", w: 1.2, d: 0.6, h: 0.45 });
  const items = [floor, back, left, table];
  assert.deepEqual(items.map(isStructure), [true, true, true, false]);
  assert.deepEqual(items.map((i) => itemLabel(i, items)), ["地板", "后墙（地图上方）", "左墙", "物件1 · 1.2×0.6 米"]);
  assert.equal(itemLabel(item({ type: "sofa" }), items), "沙发");
  assert.deepEqual(roomBox(items), { x0: -3, x1: 3, y0: -2.5, y1: 2.5 });
});

test("文字说明：连续动作只管第一帧，摆不出来的直接说", () => {
  const n = stageTextNotes("小女孩骑着三轮车冲过来，然后妈妈把车折叠放进后备箱");
  assert.deepEqual(n.map((x) => x.key), ["motion", "fold", "trunk"]);
  assert.match(n[0].text, /3D 只管第一帧/);
  assert.equal(stageTextNotes("Mom lifts the trike", doc([fig()])).some((x) => x.key === "carry"), true);
  assert.equal(stageTextNotes("Mom lifts the trike", doc([fig({ pose: "carry" })])).some((x) => x.key === "carry"), false);
  assert.deepEqual(stageTextNotes("孩子坐在车上笑"), []);
});

test("文字说明：推人不算推车（TC003 #5「Emily 轻轻推了他一下」）", () => {
  const push = (t: string) => stageTextNotes(t).some((x) => x.key === "push");
  assert.equal(push("Emily 轻轻推了他一下，Leo 笑着往前骑了一小段"), false);
  assert.equal(push("Emily gives a gentle push, Leo rides forward a little"), false);
  assert.equal(push("妈妈推着他往前走"), false);
  assert.equal(push("Ryan在后方轻轻推三轮车"), true);
  assert.equal(push("Dad pushes the trike along the path"), true);
  assert.equal(push("爸爸握着推杆"), true);
});

test("文字里的人：家里没有 / 3D 里没有都要说", () => {
  const ms = [{ id: "m1", name: "Leo", role: "son" as const, kind: "child" as const }];
  assert.match(castTextIssues("小女孩坐在车上", ms, [fig()]).join(), /没有女孩.*Leo/);
  assert.match(castTextIssues("妈妈在旁边", [{ id: "m2", name: "Amy", role: "mom" as const, kind: "adult" as const }], [fig()]).join(), /没有大人人偶/);
  assert.deepEqual(castTextIssues("小男孩坐在车上", ms, [fig()]), []);
});

test("机位在墙外 / 家具里：能查出来，并给出墙内的位置；敞开的一边不算", () => {
  const items = [item({ id: "fl", w: 6, d: 5, h: 0.02 }), item({ id: "bw", y: 2.5, w: 6, d: 0.1, h: 2.6 }), item({ id: "sofa", type: "sofa", x: 2, y: 1.5, w: 1.8, d: 0.9, h: 0.8 })];
  const out = wallBetween([0, 3.5], 1.2, items);
  assert.equal(out?.wall.id, "bw");
  assert.ok(out!.inside[1] < 2.45 && out!.inside[1] > 2);
  assert.equal(wallBetween([0, -4], 1.2, items), null);
  assert.equal(wallBetween([0, 3.5], 3, items), null, "高过墙顶不算");
  assert.equal(itemAt([2, 1.5], 0.5, items)?.id, "sofa");
  assert.equal(itemAt([2, 1.5], 1.2, items), undefined);
});

test("站在车的左右前后：按车头方向算，面向车", () => {
  const l = relSpot(0, 90, 1);
  assert.deepEqual([l.dx, l.dy], [-1, 0]);
  assert.equal(l.yaw, 90);
  const f = relSpot(90, 0, 1);
  assert.deepEqual([f.dx, f.dy], [-1, 0]);
});

test("平衡车立着没人骑：平台自动让大人扶住车把，手碰到握把，人在车外", () => {
  for (const yaw of [0, 90, 200]) {
    const d: StagePose = { bike: [1, 2], bikeYaw: yaw, bikeLift: 0, bikePitch: 0, bikeRoll: 0, bikeGround: 0, figures: [{ id: "a", kind: "adult", pose: "stand", onProduct: false, dx: 1.2, dy: 0.3, yaw: 0 }] };
    assert.ok(needsHolder(d, KB002_RIG));
    const { doc, notes } = normalizeStage(d, KB002_RIG);
    const f = doc.figures[0];
    assert.equal(f.pose, "hold");
    assert.ok(handContacts(f, doc as never, KB002_RIG).includes("grip"), `${yaw}° 手没碰到车把`);
    assert.ok(!needsHolder(doc, KB002_RIG));
    assert.ok(notes.some((n) => n.includes("扶住车把")));
    const yr = (yaw * Math.PI) / 180;
    const along = f.dx * -Math.sin(yr) + f.dy * Math.cos(yr);
    const lat = f.dx * Math.cos(yr) + f.dy * Math.sin(yr);
    assert.ok(Math.hypot(along / 0.4, lat / 0.224) > 1, `${yaw}° 人在车里`);
  }
  const ride: StagePose = { bike: [0, 0], bikeYaw: 0, bikeLift: 0, bikePitch: 0, bikeRoll: 0, bikeGround: 0, figures: [{ id: "k", kind: "child", pose: "ride", onProduct: true, dx: 0, dy: 0, yaw: 0 }] };
  assert.ok(!needsHolder(ride, KB002_RIG));
});

test("换场地后人站进沙发里：自动挪到空地", () => {
  const sofa = item({ id: "sofa", x: 1, y: 0, w: 1.2, d: 0.8, h: 0.8 });
  const { doc: n, notes } = normalizeStage(doc([fig({ kind: "adult", dx: 1, dy: 0 })], { bikeRoll: 90 }), KB002_RIG, [sofa]);
  assert.ok(notes.some((x) => x.includes("家具")), notes.join(" | "));
  const f = n.figures[0];
  assert.ok(Math.abs(f.dx - 1) > 0.6 + 0.25 || Math.abs(f.dy) > 0.4 + 0.25, `${f.dx},${f.dy}`);
});

test("动作写了从后面推三轮车：人站到车后面、双手扶靠背；推人不算", () => {
  const rig = estimateRig(0.8, 0.5, 0.6, "tricycle");
  const d = doc([fig({ id: "r", kind: "adult", pose: "hold", dx: 0.29, dy: 0.5, yaw: -150, h: 1.83, action: "Ryan在后方轻轻推三轮车" }), fig({ id: "l", onProduct: true, pose: "ride", action: "Leo坐在座椅上蹬脚踏" })]);
  const { doc: n, notes } = normalizeStage(d, rig);
  const r = n.figures[0];
  assert.ok(r.dy < -0.4 && Math.abs(r.dx) < 0.05, JSON.stringify(r));
  // 机位在车的右后方：推车的人站到车后偏左，不挡镜头
  const side = normalizeStage(d, rig, [], [1.23, -1.03]).doc.figures[0];
  assert.ok(side.dy < -0.4 && side.dx < -0.3, JSON.stringify(side));
  assert.equal(r.yaw, 0);
  assert.ok(r.custom?.handL && r.custom.handR);
  assert.ok(Math.abs(r.custom!.handL![1] - (rig.seatY + 0.15)) < 0.01);
  assert.ok(r.custom!.handL![2] > 0.3 && r.custom!.handL![2] < 0.7, JSON.stringify(r.custom));
  assert.match(notes.join(), /推车：已站到车后面/);
  assert.deepEqual(normalizeStage(n, rig).notes, []);
  assert.equal(needsPusher(doc([fig({ kind: "adult", action: "Emily 蹲在 Leo 旁边，轻轻推了他一下" })])).length, 0);
  assert.equal(needsPusher(doc([fig({ kind: "adult", action: "Ryan从画面右侧把系着红色蝴蝶结的白色三轮车慢慢推到 Leo 面前停下" })])).length, 1);
  assert.equal(needsPusher(doc([fig({ kind: "adult", action: "Daniel从车库推出平衡车" })])).length, 1);
});

test("推车的人手放在靠背上：提示词写推车、不写「手没碰车」", () => {
  const rig = estimateRig(0.8, 0.5, 0.6, "tricycle");
  const d = doc([fig({ id: "r", kind: "adult", pose: "hold", dx: 0.29, dy: 0.5, yaw: -150, h: 1.83, action: "Ryan在后方轻轻推三轮车" }), fig({ id: "l", onProduct: true, pose: "ride", action: "Leo坐在座椅上蹬脚踏" })]);
  const n = normalizeStage(d, rig, [], [1.58, -0.28]).doc;
  const t = blockingText({ lens: 50, camPos: [1.58, -0.28, 1.5], lookAt: [0, 0, 0.27], bike: [0, 0], bikeYaw: 0, figures: n.figures } as never, rig);
  assert.match(t, /bending down \(knees bent\)[^.]*hands on the low seat back, pushing it/);
  assert.doesNotMatch(t, /hands not touching/);
});

test("动作写了双手握车把、3D 里手悬空：自动站到车把旁，双手放到两个握把上，动作文字不改", () => {
  const rig = estimateRig(0.8, 0.5, 0.6, "tricycle");
  const action = "Ryan弯腰双手握住白色三轮车的黑色车把，轻轻左右转动试了试转向，然后直起身，满意地点了下头";
  const d = doc([fig({ id: "r", kind: "adult", pose: "hold", dx: 0.46, dy: -0.22, yaw: -64, h: 1.83, action })]);
  const { doc: n, notes } = normalizeStage(d, rig);
  const r = n.figures[0];
  assert.deepEqual(handContacts(r, n as never, rig), ["grip", "grip"]);
  assert.equal(r.action, action);
  assert.ok(notes.some((x) => x.includes("握车把")));
  assert.equal(r.custom?.lean, 1, "写了弯腰：上身往前弯，不是蹲下");
  assert.deepEqual(normalizeStage(n, rig).notes, []);
  // 只写英文动作也认
  const e = normalizeStage(doc([fig({ id: "r", kind: "adult", pose: "hold", dx: 0.46, dy: -0.22, yaw: -64, h: 1.83, actionEn: "gripping the black handlebars with both hands" })]), rig).doc.figures[0];
  assert.ok(handContacts(e, n as never, rig).includes("grip"));
});

test("双手握车把的静帧提示词：写明手握在横杆两头的握把上，不握中间的白管", () => {
  const rig = estimateRig(0.8, 0.5, 0.6, "tricycle");
  const action = "Ryan弯腰双手握住白色三轮车的黑色车把";
  const { doc: n } = normalizeStage(doc([fig({ id: "r", kind: "adult", pose: "hold", dx: 0.46, dy: -0.22, yaw: -64, h: 1.83, action })]), rig);
  const l = { lens: 28, camPos: [0, -1.1, 0.35], lookAt: [0, 0, 0.27], bike: [0, 0], bikeYaw: 0, figure: true, figures: n.figures, aspect: 0.563 };
  const t = blockingText(l as never, rig, true);
  assert.ok(t.includes("both hands on the end grips of the handlebar, not the bar between"), t);
});

test("写了扶车座：大人站到车座旁边，一只手碰到车座；车上的孩子不动", () => {
  const d = doc([fig({ id: "k", onProduct: true, pose: "ride", dx: 0, dy: 0 }), fig({ id: "m", kind: "adult", h: 1.68, pose: "hold", dx: 0.45, dy: 0.32, yaw: -125, action: "Maya在旁边跟着，伸手扶了一下车座" })]);
  const { doc: n, notes } = normalizeStage(d, KB002_RIG, [], [1, -1.6]);
  assert.match(notes.join(), /扶住车座/);
  assert.equal(n.figures[0].onProduct, true);
  // 不跨在车上，从镜头看也不叠在车上
  assert.ok(Math.hypot(n.figures[1].dx, n.figures[1].dy) >= 0.52, JSON.stringify(n.figures[1]));
  // 从机位 [1,-1.6] 看，和车横向错开至少 0.4 米
  const [cx, cy] = [1, -1.6];
  const perp = Math.abs(-cx * (n.figures[1].dy - cy) - -cy * (n.figures[1].dx - cx)) / Math.hypot(cx, cy);
  assert.ok(perp >= 0.4, `${perp} ${JSON.stringify(n.figures[1])}`);
  const l = { ...n, camPos: [1, -1.6, 1.35], camTarget: [0, 0, 0.4] } as never;
  assert.ok(handContacts(n.figures[1], l, KB002_RIG).includes("seat"));
  assert.ok(Math.hypot(n.figures[1].dx, n.figures[1].dy) >= 0.35);
  assert.deepEqual(normalizeStage(n, KB002_RIG).notes.filter((x) => /扶车座/.test(x)), []);
});

test("大人扶车把蹲下：站得离车够远，膝盖不插进车里", () => {
  const d = doc([fig({ id: "m", kind: "adult", h: 1.68, pose: "stand", dx: 0.8, dy: 0, action: "一手扶着车把" })]);
  const { doc: n } = normalizeStage(d, KB002_RIG);
  assert.ok(Math.abs(n.figures[0].dx) >= 0.55, String(n.figures[0].dx));
});

test("旧摆法：大人蹲在车把跟前（看着像骑童车）→ 重新站远", () => {
  const d = doc([fig({ id: "m", kind: "adult", h: 1.68, pose: "hold", dx: 0.47, dy: 0.14, yaw: -90, custom: { hip: [0, 0.4536, 0], handL: [0, 0.51, 0.3], handR: [0, 0.51, 0.47] }, action: "Maya一手扶着白色平衡车车把，把车推到 Zoe 面前" })]);
  const { doc: n } = normalizeStage(d, KB002_RIG);
  assert.ok(Math.hypot(n.figures[0].dx, n.figures[0].dy) >= 0.52, JSON.stringify(n.figures[0]));
});

test("机位从侧面正对车把：大人扶车把不站在车后（从镜头看叠在车上），换到不挡车的位置", () => {
  const d = doc([fig({ id: "m", kind: "adult", h: 1.68, pose: "hold", dx: 0.6, dy: 0.2, yaw: -90, action: "Maya扶着车把" })]);
  const cam: [number, number] = [-3, 0.2];
  const { doc: n } = normalizeStage(d, KB002_RIG, [], cam);
  const m = n.figures[0];
  assert.ok(viewScore(cam, [0, 0], [m.dx, m.dy]) < 1, JSON.stringify(m));
  assert.ok(holdsGrip(m, n, KB002_RIG));
});
