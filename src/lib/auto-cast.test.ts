import { test } from "node:test";
import assert from "node:assert/strict";
import { actionFromText, awayFromCam, bindFigures, castLayout, ownText, fillActions, clearOfProduct, seatsOf } from "@/lib/auto-cast";
import type { FigureSpec } from "@/lib/figures";
import { autoLayout } from "@/lib/shorts-set";

const fam = [
  { id: "d", name: "Daniel", kind: "adult" as const, h: 1.8 },
  { id: "a", name: "Aiko", kind: "adult" as const },
  { id: "k", name: "Kai", kind: "child" as const, h: 1 },
];

test("按分镜点到的名字放人：骑车的小孩骑上去，其他人站在两边不挡镜头", () => {
  const base = autoLayout({ camera: "中景", description: "Kai骑着平衡车滑行，爸爸Daniel在后面小跑" }, 3);
  const l = castLayout(base, "Kai骑着平衡车滑行，爸爸Daniel在后面小跑", fam);
  const kai = l.figures!.find((f) => f.memberId === "k")!;
  const dan = l.figures!.find((f) => f.memberId === "d")!;
  assert.equal(l.figures!.length, 2);
  assert.ok(kai.onProduct && kai.pose === "ride");
  assert.equal(dan.h, 1.8);
  // 人在产品旁边，不在摄影机和产品之间
  const [cx, cy] = base.camPos;
  assert.ok(dan.dx * cx + dan.dy * cy <= 0);
});

test("写了谁的手就蹲着；没点到名字不放人；摆过的不动", () => {
  const base = autoLayout({ camera: "特写", description: "" }, 2);
  const l = castLayout(base, "爸爸Daniel的手调整座椅", fam);
  assert.equal(l.figures![0].pose, "crouch");
  assert.equal(castLayout(base, "只拍车", fam).figures, undefined);
  const kept = { ...base, figures: [{ id: "x", kind: "child" as const, pose: "stand" as const, onProduct: false, dx: 1, dy: 0, yaw: 0 }] };
  assert.equal(castLayout(kept, "Kai", fam), kept);
});

test("人站在车身外面、互不重叠：不管机位从哪个方向拍", () => {
  for (let i = 0; i < 8; i++) {
    const base = autoLayout({ camera: "特写", description: "" }, i);
    const l = castLayout(base, "爸爸Daniel的手调整座椅，妈妈Aiko在旁边，Kai看着", fam, 0.8);
    const fs = l.figures!;
    for (const f of fs) {
      // 车沿南北放（yaw 0）：长 0.8、宽约 0.45；人中心要在车身外至少 0.3 米
      const e = Math.hypot(f.dy / 0.4, f.dx / 0.224);
      assert.ok(e > 1.5, `#${i} ${f.memberId} 在车里 (${f.dx}, ${f.dy})`);
    }
    for (let a = 0; a < fs.length; a++)
      for (let b = a + 1; b < fs.length; b++) assert.ok(Math.hypot(fs[a].dx - fs[b].dx, fs[a].dy - fs[b].dy) > 0.45, `#${i} 两个人重叠`);
  }
});

test("人撞进产品 / 两人叠在一起：自动挪到车外、分开，骑车的人不动", () => {
  const f = (id: string, dx: number, dy: number, pose: FigureSpec["pose"] = "crouch", onProduct = false): FigureSpec => ({ id, kind: "adult", pose, onProduct, dx, dy, yaw: 0 });
  const r = clearOfProduct([f("r", 0, 0, "ride", true), f("a", 0.1, -0.3), f("b", 0.12, -0.32, "stand")], 0, 0.8);
  assert.deepEqual(r.moved.sort(), ["a", "b"]);
  const [rider, a, b] = r.figures;
  assert.equal(rider.dx, 0);
  for (const p of [a, b]) assert.ok(Math.hypot(p.dy / 0.4, p.dx / 0.224) > 1.3, JSON.stringify(p));
  assert.ok(Math.hypot(a.dx - b.dx, a.dy - b.dy) >= 0.42);
  assert.deepEqual(clearOfProduct([f("a", 0.9, 0)], 0, 0.8).moved, []);
});

test("写了「指着」就摆指向、「扶着」就摆双手扶，并且站得离车更近", () => {
  const base = autoLayout({ camera: "特写", description: "" }, 2);
  const l = castLayout(base, "爸爸Daniel扶着车把，妈妈Aiko在旁指着座椅", fam, 0.8);
  const [d, a] = l.figures!;
  assert.equal(d.pose, "hold");
  assert.equal(a.pose, "point");
  const s = castLayout(base, "爸爸Daniel在旁边，妈妈Aiko在旁边", fam, 0.8).figures!;
  assert.ok(Math.hypot(d.dx, d.dy) < Math.hypot(s[0].dx, s[0].dy));
});

test("未出镜的拍摄者不把自己的蹲姿动作算到 Zoe 头上", () => {
  const text = "Zoe 想把车推到儿童房门外去，车头卡在地毯边缘没有过去，Zoe 推了两下没推动，皱起脸有点着急。Maya 走过来，没有直接帮她推，而是蹲下指了指座椅后面露出的座管，又比比车把高度，示意 Zoe 换个方向。";
  const members = [{ id: "zoe", name: "Zoe", kind: "child" as const }];
  const others = [{ name: "Maya" }];
  const base = autoLayout({ camera: "中景", description: text }, 3);
  const cast = castLayout(base, text, members, 0.8, [], others);
  assert.equal(cast.figures?.[0].pose, "hold");
  const withActions = fillActions({ ...cast, figures: cast.figures!.map((f) => ({ ...f, action: "" })) }, text, members, others);
  assert.doesNotMatch(withActions.figures?.[0].action ?? "", /Maya|蹲/);
});

test("写了「坐在长椅上」就摆坐姿，「推出」车就摆扶车", () => {
  const base = autoLayout({ camera: "中景", description: "" }, 2);
  const l = castLayout(base, "爸爸Daniel从车库推出平衡车，妈妈Aiko坐在长椅上鼓掌", fam, 0.8);
  assert.deepEqual(l.figures!.map((f) => f.pose), ["hold", "sit"]);
});

test("动作按这个人自己那段话判断：隔着逗号也认得「抓住车把」", () => {
  const base = autoLayout({ camera: "中景", description: "" }, 2);
  const l = castLayout(base, "爸爸Daniel跑过去，双手抓住车把，妈妈Aiko在旁边笑着拍手", fam, 0.8);
  assert.deepEqual(l.figures!.map((f) => f.pose), ["hold", "stand"]);
});

test("离镜头太近的人挪到产品另一侧，不撞进产品；扶着车把的人不挪", () => {
  const a = { id: "a", kind: "adult" as const, pose: "point" as const, onProduct: false, dx: 0.15, dy: -0.9, yaw: 0 };
  const h = { id: "h", kind: "adult" as const, pose: "hold" as const, onProduct: false, dx: 0.4, dy: -0.5, yaw: 0, custom: { handL: [0, 0.5, 0.3] as [number, number, number] } };
  const r = awayFromCam([a, h], [0, -1.6], ["a", "h"], 0, 0.8);
  assert.deepEqual(r.moved, ["a"]);
  const f = r.figures.find((x) => x.id === "a")!;
  assert.ok(f.dy > 0.4, "挪到产品后面");
  assert.deepEqual(r.figures.find((x) => x.id === "h"), h);
});

test("人偶「动作」栏按分镜自动填：取这个人自己那段话的第一句，不带下一个人的称呼", () => {
  const text = "爸爸Daniel的手调整平衡车座椅高度，按下快拆杆，然后锁紧。妈妈Aiko的手在旁指着座椅高度指示线。";
  assert.equal(actionFromText(text, "Daniel", fam), "Daniel的手调整平衡车座椅高度，按下快拆杆，然后锁紧");
  assert.equal(actionFromText(text, "Aiko", fam), "Aiko的手在旁指着座椅高度指示线");
  const base = autoLayout({ camera: "特写", description: "" }, 2);
  const l = castLayout(base, text, fam, 0.8);
  const f = fillActions({ ...l, figures: l.figures!.map((x, i) => (i ? { ...x, action: "自己写的" } : x)) }, text, fam);
  assert.deepEqual(f.figures!.map((x) => x.action), ["Daniel的手调整平衡车座椅高度，按下快拆杆，然后锁紧", "自己写的"]);
});

test("「放进座椅、一坐进去」算骑在车上；动作只按画面描述填，不拿机位里的「上半身」", () => {
  const fam3 = [
    { id: "ryan", name: "Ryan", kind: "adult" as const },
    { id: "leo", name: "Leo", kind: "child" as const },
  ];
  const text = "Ryan 把 Leo 抱起来，轻轻放进三轮车的黑色座椅里。Leo 一坐进去就咧嘴大笑，双手马上抓住车把。Ryan 站在旁边笑着看他。";
  const base = autoLayout({ camera: "中景", description: text }, 3);
  const l = castLayout(base, `画面包含 Ryan 和 Leo 上半身以及三轮车。 ${text}`, fam3);
  const leo = l.figures!.find((f) => f.memberId === "leo")!;
  assert.equal(leo.pose, "ride");
  assert.equal(leo.onProduct, true);
  const f = fillActions({ ...l, figures: l.figures!.map((x) => ({ ...x, action: "" })) }, text, fam3);
  assert.ok(!f.figures!.some((x) => /上半身/.test(x.action ?? "")));
  assert.match(f.figures!.find((x) => x.memberId === "leo")!.action ?? "", /^Leo\s*一坐进去/);
});

test("运镜默认手持微晃：画面里推车、拉手不算推拉镜头", () => {
  assert.equal(autoLayout({ camera: "中景，从侧后方拍，手持跟拍", description: "Ryan 推着三轮车，Emily 拉着 Leo 的手" }, 3).move?.kind, "handheld");
  assert.equal(autoLayout({ camera: "中景", description: "" }, 1).move?.kind, "handheld");
  assert.equal(autoLayout({ camera: "中景，镜头慢慢推近", description: "" }, 1).move?.kind, "push");
  assert.equal(autoLayout({ camera: "固定机位", description: "" }, 1).move?.kind, "static");
});

test("按小句拆每个人的动作：句中提到别人不截断", () => {
  const mem = [{ name: "Ryan" }, { name: "Emily" }, { name: "Leo" }];
  const t5 = "换到 Miller 家车库门口，Emily 蹲在 Leo 旁边，指着三轮车的前篮，Leo 伸手去摸篮子，然后 Emily 轻轻推了他一下，Leo 笑着往前骑了一小段。";
  assert.equal(actionFromText(t5, "Emily", mem), "Emily蹲在 Leo 旁边，指着三轮车的前篮，轻轻推了他一下");
  assert.equal(actionFromText(t5, "Leo", mem), "Leo伸手去摸篮子，笑着往前骑了一小段");
  const t6 = "Ryan 和 Emily 站在车库门口，看着 Leo 骑着三轮车朝他们过来，两人都笑着鼓掌。Leo 在车上开心大笑。";
  assert.equal(actionFromText(t6, "Ryan", mem), "Ryan站在车库门口，看着 Leo 骑着三轮车朝他们过来，两人都笑着鼓掌");
  assert.equal(actionFromText(t6, "Leo", mem), "Leo在车上开心大笑");
  const t4 = "Ryan 在后方轻轻推三轮车，Leo 坐在座椅上自己蹬脚踏，三轮车在水泥地上慢慢向前移动。Leo 笑出声，回头看了一眼 Ryan。";
  assert.equal(actionFromText(t4, "Leo", mem), "Leo坐在座椅上自己蹬脚踏，笑出声，回头看了一眼 Ryan");
  assert.equal(actionFromText("特写：Leo 的小手抓住车把", "Leo", mem), "Leo的小手抓住车把");
});

test("孩子写了踩脚踏 / 蹬：放到车上骑；一键修复不把动作改成站在车旁", () => {
  const fam3 = [{ id: "ryan", name: "Ryan", kind: "adult" as const }, { id: "leo", name: "Leo", kind: "child" as const }];
  const text = "特写：Leo 的小手抓住黑色车把把手，手指收紧，然后一只脚踩上脚踏，试着向前蹬。";
  const l = castLayout(autoLayout({ camera: "特写，低角度", description: text }, 2), text, fam3 as never, 0.8);
  assert.equal(l.figures!.find((f) => f.memberId === "leo")?.onProduct, true);
  assert.equal(autoLayout({ camera: "特写，低角度", description: "" }, 2).camPos[2], 0.5);
});

test("机位高低、车头只看机位栏；写了蹲优先蹲姿", () => {
  const t5 = "Emily 蹲在 Leo 旁边，指着三轮车的前篮，Leo 笑着往前骑了一小段。";
  const l = autoLayout({ camera: "中景，从正面稍侧拍，手持", description: t5 }, 4);
  assert.equal(l.camPos[2] > 1, true);
  assert.equal(l.bikeYaw, 180);
  assert.equal(autoLayout({ camera: "中景，从侧后方拍，手持跟拍", description: "Leo 笑出声，回头看了一眼 Ryan" }, 3).bikeYaw, 0);
  const fam = [
    { id: "emily", name: "Emily", kind: "adult" as const },
    { id: "leo", name: "Leo", kind: "child" as const },
  ];
  const c = castLayout(l, t5, fam as never, 0.8);
  assert.equal(c.figures!.find((f) => f.memberId === "emily")?.pose, "crouch");
});

test("castLayout：写了坐在沙发上的人坐到沙发上，不坐地上", () => {
  const base = { lens: 26, camPos: [0, -1.6, 1.35] as [number, number, number], lookAt: [0, 0, 0.35] as [number, number, number], bike: [0, 0] as [number, number], aspect: 9 / 16, source: "" };
  const l = castLayout(base, "Leo骑着三轮车过来，Emily坐在沙发上夸他", [{ id: "e", name: "Emily", kind: "adult" }, { id: "l", name: "Leo", kind: "child" }], 0.8, seatsOf([{ type: "sofa", x: 0, y: 2.55, yaw: 0 }]));
  const e = l.figures!.find((f) => f.memberId === "e")!;
  assert.equal(e.pose, "sit");
  assert.ok(Math.abs(e.dy - 2.4) < 0.01 && e.custom?.hip?.[1] === 0.45);
  assert.equal(e.yaw, 180);
});

test("ownText：句首不是人名、小句里只有一个家人，也算他的动作", () => {
  const ms = [{ name: "Emily" }, { name: "Leo" }];
  assert.equal(ownText("同一家人换到客厅，暖灯下 Emily 坐在地毯边，Leo 骑过来", "Emily", ms), "坐在地毯边");
});

test("bindFigures: 没绑人的人偶按分镜里的名字绑上，骑车的绑小孩", () => {
  const members = [
    { id: "ryan", name: "Ryan", kind: "adult" as const, h: 1.83 },
    { id: "leo", name: "Leo", kind: "child" as const, h: 0.95 },
    { id: "emily", name: "Emily", kind: "adult" as const, h: 1.65 },
  ];
  const l = {
    camPos: [0, -2, 1] as [number, number, number],
    lookAt: [0, 0, 0.5] as [number, number, number],
    figures: [
      { id: "x", kind: "child" as const, pose: "ride" as const, onProduct: true, dx: 0, dy: 0, yaw: 0 },
      { id: "y", kind: "adult" as const, pose: "sit" as const, onProduct: false, dx: 1, dy: 0, yaw: 0 },
    ],
  };
  const out = bindFigures(l as never, "Leo 骑着车，Ryan 坐在旁边鼓掌", members) as unknown as { figures: FigureSpec[] };
  assert.deepEqual(out.figures.map((f) => f.memberId), ["leo", "ryan"]);
  assert.equal(out.figures[1].h, 1.83);
  const keep = { ...l, figures: [{ ...l.figures[0], memberId: "leo" }] };
  assert.equal(bindFigures(keep as never, "Leo", members), keep);
});
