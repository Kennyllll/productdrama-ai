import assert from "node:assert/strict";
import test from "node:test";
import { draftNoviceShots } from "@/lib/novice-draft";

const shot = { beat: "", description: "展示产品全貌", caption: "字幕", useSeconds: 3.5 };

test("novice setup creates drafts for all the selected shots, in order", () => {
  let next = 0;
  const shots = draftNoviceShots([shot, { ...shot, beat: "特写", useSeconds: 6.5 }, shot], () => String(++next));
  assert.deepEqual(shots.map(({ id, beat, stage, useSeconds, genSeconds }) => [id, beat, stage, useSeconds, genSeconds]), [
    ["1", "开头", "draft", 3.5, 4], ["2", "特写", "draft", 6.5, 7], ["3", "第 3 镜", "draft", 3.5, 4],
  ]);
  assert.ok(shots.every((s) => s.layout === null && s.frameJobId === null && s.caption === "字幕"));
});

test("missing shot description and out-of-range length identify the shot that needs editing", () => {
  assert.throws(() => draftNoviceShots([], () => "1"), /安排 1 到 16 个镜头/);
  assert.throws(() => draftNoviceShots([shot, { ...shot, description: "  " }], () => "1"), /第 2 镜要拍什么/);
  assert.throws(() => draftNoviceShots([shot, shot, { ...shot, useSeconds: 13 }], () => "1"), /第 3 镜请填写 1 到 12 秒/);
});
