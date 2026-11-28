import { test } from "node:test";
import assert from "node:assert/strict";
import { castLayout } from "@/lib/auto-cast";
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
