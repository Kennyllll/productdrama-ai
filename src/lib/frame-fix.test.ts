import { test } from "node:test";
import assert from "node:assert/strict";
import { frameFixPlan, issueKind } from "@/lib/frame-fix";

test("一键解决：TC003 #6 的 2 条都不是首帧的错，直接通过", () => {
  const p = frameFixPlan({ issues: ["左侧成年女性没有鼓掌，双手垂在身侧。", "两名成人的头部均完整露出，没有按3D布局被画面上边缘裁切。"], product: [] });
  assert.equal(p.redo.length, 0);
  assert.equal(p.ignore.length, 2);
});

test("一键解决：姿势、产品错误要重出（TC003 #5）", () => {
  assert.equal(issueKind("小孩双手伸向前篮，没有握在车把把手上。"), "redo");
  assert.equal(issueKind("小孩没有将双脚分别踩在前轮曲柄两端的脚踏上。"), "redo");
  assert.equal(issueKind("三轮车前端朝向画面左侧，与3D布局要求的朝向相机及画面右侧相反"), "redo");
  const p = frameFixPlan({ issues: ["画面中可见三只脚踏，多出了一只。", "Leo 没有挥手"], product: ["画面中可见三只脚踏，多出了一只。"] });
  assert.deepEqual(p.redo, ["画面中可见三只脚踏，多出了一只。"]);
  assert.equal(p.ignore.length, 1);
});

test("拍摄者的手或胳膊入镜要重出首帧，哪怕只露出一小截，旧检查也能重出", () => {
  const issues = ["拍摄者的手：画面边缘露出一小截胳膊", "拍摄者的手：手太大（约占画面宽度 25%，上限 15%），没有挥手"];
  assert.deepEqual(frameFixPlan({ issues }), { ignore: [], redo: issues });
});
