import assert from "node:assert/strict";
import test from "node:test";
import { autoLayout } from "@/lib/shorts-set";
import { stageConsistencyIssues, stageMeasurementPrompt, stageSamples, type StageSample } from "@/lib/stage-consistency";

const expected: StageSample[] = [
  { t: 0, product: [0.3, 0.5, 0.7, 0.85], people: [0.35, 0.2, 0.65, 0.8] },
  { t: 1, product: [0.2, 0.43, 0.8, 0.95], people: [0.29, 0.05, 0.71, 0.95] },
];

test("sampled frame measurements pass within tolerance and flag subject size, position and wrong camera travel", () => {
  const aligned = [{ t: 0, product: [0.31, 0.52, 0.69, 0.84], people: [0.36, 0.22, 0.66, 0.8] }, expected[1]];
  assert.deepEqual(stageConsistencyIssues(expected, aligned), []);
  const wrong = [aligned[0], { t: 1, product: [0.05, 0.5, 0.29, 0.73], people: [0.57, 0.45, 0.8, 0.85] }];
  const issues = stageConsistencyIssues(expected, wrong);
  assert.ok(issues.some((issue) => issue.includes("产品的位置")));
  assert.ok(issues.some((issue) => issue.includes("人物的大小")));
  assert.ok(issues.some((issue) => issue.includes("核对运镜")));
  assert.deepEqual(stageConsistencyIssues(expected, [{ t: 0, product: null, people: [0.8, 0, 0.1, 1] }]), []);
  assert.match(stageMeasurementPrompt(expected), /0, 1/);
  assert.equal(stageMeasurementPrompt([{ t: 0 }]), "");
});

test("stage projection follows camera keys and removes product expectations for detail shots", () => {
  const layout = { ...autoLayout({ camera: "中景，推近", description: "展示产品" }, 0), bikeYaw: 180 };
  const dims = { length: 0.8, height: 0.6, width: 0.36 };
  const frames = stageSamples(layout, dims, [0, 1], 2, true);
  assert.ok(frames.every((sample) => sample.product));
  assert.notDeepEqual(frames[0].product, frames[1].product);
  assert.equal(stageSamples(layout, dims, [0], 2, false)[0].product, undefined);
});
