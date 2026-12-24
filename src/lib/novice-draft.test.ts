import assert from "node:assert/strict";
import test from "node:test";
import { draftNoviceShots, noviceCameraOf, noviceCameraText, noviceStory } from "@/lib/novice-draft";
import { MOVES } from "@/lib/shorts-set";

const shot = { beat: "", description: "展示产品全貌", caption: "字幕", useSeconds: 3.5 };

test("novice camera choices migrate old text and round-trip every move", () => {
  assert.deepEqual(noviceCameraOf("近景，固定机位，低角度"), { size: "近景", angle: "低机位", move: "static" });
  assert.deepEqual(noviceCameraOf("wide, orbit left, from the back"), { size: "全景", angle: "侧后方", move: "orbitL" });
  for (const { id: move } of MOVES) {
    const camera = { size: "全景", angle: "俯拍", move } as const;
    assert.deepEqual(noviceCameraOf(noviceCameraText(camera)), camera);
  }
});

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

test("one-click story follows the selected beats and keeps editable, non-Chinese speech separate", () => {
  const input = { style: "pov-gift", product: "Bike", place: "前院", occasion: "生日", actor: "Maya", rides: true, brief: "第一次尝试", alternate: false };
  const story = noviceStory(input);
  assert.equal(story.length, 3);
  assert.match(story[0].description, /Maya.*前院 · 生日/);
  assert.match(story[1].description, /Maya 骑上车.*第一次尝试/);
  assert.notEqual(story[0].line, noviceStory({ ...input, alternate: true })[0].line);
  assert.notEqual(story[0].camera, noviceStory({ ...input, alternate: true })[0].camera);
  const draft = draftNoviceShots([{ ...story[0], line: "Look here!" }], () => "1")[0];
  assert.match(draft.motionPrompt, /Look here!/);
  assert.throws(() => draftNoviceShots([{ ...story[0], line: "看这里" }], () => "1"), /台词不能用中文/);
});
