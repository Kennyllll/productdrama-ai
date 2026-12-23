import { test } from "node:test";
import assert from "node:assert/strict";
import { FILMER_HAND_FRAME_CHECK, FILMER_HAND_VIDEO_CHECK, frameProductIssues, filmerHandIssues, filmerHandWidthIssue, shortFrameCheckPrompt, shortVideoCheckPrompt, type HandFrame } from "./vision-qa";

test("首帧和视频质检认可分镜写明的表情和视线，不豁免遮挡或物理问题", () => {
  const description = "Zoe 坐在平衡车座椅上，微笑看向镜头。";
  const base = { productName: "平衡车", productFacts: "", description, framePrompt: "Zoe smiles at the camera.", facts3d: "Zoe rides with both hands on the grips.", holiday: "none", noBox: true };
  const reel = { productName: base.productName, productFacts: "", shotText: `${description} She then looks down.` };
  for (const prompt of [
    shortFrameCheckPrompt({ ...base, realismRef: Buffer.alloc(0) }),
    shortFrameCheckPrompt({ ...base, car: { person: "Zoe" } }),
    shortVideoCheckPrompt({ ...reel, productAbsent: false }),
    shortVideoCheckPrompt({ ...reel, productAbsent: true }),
  ]) {
    assert.ok(prompt.includes(description));
    assert.match(prompt, /explicitly scripted action, gaze or expression.*intentional/);
    assert.match(prompt, /does not excuse impossible anatomy, unsupported products, or a filming hand obscuring the product/);
    assert.match(prompt, /More than 15% is a failure even for a scripted gesture/);
    assert.match(prompt, /"filmerHandWidthPct": number \| null/);
  }
  assert.match(shortFrameCheckPrompt(base), /only if neither the shot description nor the frame notes calls for it/);
  assert.match(shortFrameCheckPrompt({ ...base, selfie: true }), /Looking into the lens is expected in a selfie/);
});

const bad = (part: string, note = "") => ({ part, visible: "clear", same: "no", note });

test("rule #1 product issues need a majority of looks", () => {
  const runs = [[bad("seat backrest", "靠背没有孔")], [bad("Seat backrest ", "靠背是实心的")], [bad("handlebar stem", "立管是直的")]];
  assert.deepEqual(frameProductIssues(runs), ["靠背没有孔"]);
});

test("hidden, unclear or unsure parts never fail rule #1", () => {
  const runs = [0, 1, 2].map(() => [
    { part: "seat backrest", visible: "partly", same: "no", note: "看不到孔" },
    { part: "pedals and cranks", visible: "clear", same: "unsure", note: "" },
    { part: "wheels", visible: "clear", same: "yes", note: "" },
  ]);
  assert.deepEqual(frameProductIssues(runs), []);
});

test("one look counts once per part and falls back to the part name", () => {
  assert.deepEqual(frameProductIssues([[bad("logo"), bad("logo")], [bad("logo")], []]), ["logo和实物不一样"]);
  assert.deepEqual(frameProductIssues([[bad("logo")], "junk", null]), []);
});

test("首帧和视频质检保留允许的拍摄者手，并报告不自然的手", () => {
  assert.match(FILMER_HAND_FRAME_CHECK, /拍摄者的手：/);
  assert.match(FILMER_HAND_FRAME_CHECK, /overlaps any visible part of the product \(even just a wheel or grip\)/);
  assert.match(FILMER_HAND_FRAME_CHECK, /long forearm or sleeve/);
  assert.match(FILMER_HAND_FRAME_CHECK, /sharp or CGI-clean/);
  assert.match(FILMER_HAND_FRAME_CHECK, /unnaturally bent fingers/);
  assert.match(FILMER_HAND_FRAME_CHECK, /floats, or does not enter from the frame edge/);
  assert.match(FILMER_HAND_FRAME_CHECK, /Count the thumb and fingers: more than 5 digits is always an issue/);
  assert.match(FILMER_HAND_FRAME_CHECK, /拍摄者的手：手指数量不对（数到 N 根）/);
  assert.match(FILMER_HAND_FRAME_CHECK, /cut off by the frame edge or hidden behind the hand or an object/);
  assert.match(FILMER_HAND_VIDEO_CHECK, /拍摄者的手：/);
  assert.match(FILMER_HAND_VIDEO_CHECK, /In every supplied frame count its thumb and fingers: more than 5 digits is always an issue/);
  assert.match(FILMER_HAND_VIDEO_CHECK, /拍摄者的手：第 X 秒手指数量不对（N 根）/);
  assert.match(FILMER_HAND_VIDEO_CHECK, /a count that changes between frames/);
  assert.match(FILMER_HAND_VIDEO_CHECK, /not explained by a digit cut off by the frame edge or hidden behind the hand or an object/);
  assert.match(FILMER_HAND_VIDEO_CHECK, /stiff or robotic, frozen in place, jerks or morphs/);
  assert.match(FILMER_HAND_VIDEO_CHECK, /grows or moves toward the lens/);
});

const measuredHandSamples = `== hand-wave-2.mp4 act=wave side=left
0.00 0.00,0.73,0.28,0.96 5
0.25 0.00,0.73,0.28,0.96 5
0.50 0.00,0.73,0.28,0.96 5
0.75 0.00,0.73,0.28,0.96 5
1.00 0.00,0.73,0.28,0.96 5
1.25 0.00,0.73,0.28,0.96 5
1.50 0.00,0.73,0.28,0.96 5
1.75 0.00,0.73,0.28,0.96 5
2.00 0.00,0.74,0.28,0.96 5
2.25 0.00,0.65,0.31,0.88 5
2.50 0.32,0.60,0.74,0.81 5 ARM
2.75 0.17,0.44,0.50,0.65 5 cut ARM
3.00 0.06,0.40,0.45,0.64 5 ARM
3.25 0.12,0.39,0.49,0.60 5 ARM
3.50 0.14,0.37,0.53,0.58 5 ARM COV
3.75 0.17,0.38,0.52,0.58 5 ARM COV
4.00 0.17,0.36,0.53,0.58 5 ARM COV
4.25 0.20,0.38,0.56,0.60 5 ARM COV
4.50 0.18,0.40,0.54,0.61 5 ARM COV
4.75 0.19,0.40,0.56,0.63 5 cut ARM COV
5.00 0.16,0.43,0.55,0.70 5 ARM
5.25 0.13,0.49,0.53,0.75 5 ARM
5.50 0.10,0.52,0.50,0.78 5 ARM
5.75 0.08,0.54,0.50,0.79 5 ARM
== hand-reach-3.mp4 act=reach side=left
0.00 0.00,0.68,0.33,0.95 5
0.25 0.00,0.68,0.34,0.95 5
0.50 0.00,0.68,0.34,0.95 5
0.75 0.00,0.69,0.35,0.95 5
1.00 0.00,0.69,0.35,0.96 5
1.25 0.00,0.68,0.36,0.96 5
1.50 0.00,0.69,0.37,0.96 5
1.75 0.00,0.69,0.39,0.96 5
2.00 0.00,0.68,0.40,0.96 5
2.25 0.00,0.69,0.40,0.96 5
2.50 0.00,0.69,0.40,0.96 5
2.75 0.00,0.69,0.39,0.96 5
3.00 0.00,0.71,0.37,0.96 5
3.25 0.00,0.72,0.36,0.96 5
3.50 0.00,0.77,0.35,0.95 4 cut
3.75 0.00,0.81,0.30,0.95 0 cut
4.00 0.00,0.83,0.29,0.95 0 cut
4.25 0.00,0.83,0.30,0.96 0 cut
4.50 0.00,0.83,0.30,0.96 0 cut
4.75 0.00,0.86,0.30,0.97 0 cut`;

function measuredHandFrames(clip: "wave" | "reach"): HandFrame[] {
  const name = clip === "wave" ? "== hand-wave-2.mp4 act=wave side=left" : "== hand-reach-3.mp4 act=reach side=left";
  const lines = measuredHandSamples.split(/\r?\n/);
  const start = lines.indexOf(name);
  const frames: HandFrame[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("== ")) break;
    const [t, coords, digits, ...flags] = line.split(/\s+/);
    const box = coords.split(",").map(Number) as [number, number, number, number];
    frames.push({
      t: Number(t),
      box,
      digits: Number(digits),
      cut: flags.includes("cut"),
      arm: flags.includes("ARM"),
      covers: flags.includes("COV"),
    });
  }
  return frames;
}

test("真实挥手测量包含尺寸、胳膊、遮挡、静止和变大的问题", () => {
  const issues = filmerHandIssues(measuredHandFrames("wave"), "wave");
  for (const reason of ["手太大", "露出了一大截胳膊", "挡住了人或产品", "定住不动", "变大到"]) {
    assert.ok(issues.some((issue) => issue.includes(reason)), `missing ${reason}: ${issues.join("; ")}`);
  }
});

test("真实伸手测量报告过大和静止，不把被裁掉的手指数为错误", () => {
  const issues = filmerHandIssues(measuredHandFrames("reach"), "reach");
  assert.ok(issues.some((issue) => issue.includes("手太大")));
  assert.ok(issues.some((issue) => issue.includes("定住不动")));
  assert.ok(!issues.some((issue) => issue.includes("手指数量")));
});

test("逐帧手部规则接受自然挥手，并检查可见手指数量", () => {
  const goodWave: HandFrame[] = Array.from({ length: 24 }, (_, i) => {
    const center = Math.floor(i / 2) % 2 === 0 ? 0.12 : 0.17;
    return { t: i * 0.25, box: [center - 0.07, 0.78, center + 0.07, 0.94], digits: 5, cut: false, arm: false, covers: false };
  });
  assert.deepEqual(filmerHandIssues(goodWave, "wave"), []);

  const oneSixDigitFrame = goodWave.map((frame, i) => i === 4 ? { ...frame, digits: 6 } : frame);
  assert.ok(!filmerHandIssues(oneSixDigitFrame, "wave").some((issue) => issue.includes("手指数量")));
  const twoSixDigitFrames = goodWave.map((frame, i) => i === 4 || i === 5 ? { ...frame, digits: 6 } : frame);
  assert.ok(filmerHandIssues(twoSixDigitFrames, "wave").includes("拍摄者的手：第 1 秒手指数量不对（6 根）"));
  assert.ok(filmerHandIssues([{ ...goodWave[0], digits: 4 }, { ...goodWave[1], digits: 4 }], null).some((issue) => issue.includes("手指数量不对（4 根）")));
  assert.deepEqual(filmerHandIssues([{ ...goodWave[0], digits: 4, cut: true }], null), []);
  assert.deepEqual(filmerHandIssues(goodWave.map((frame) => ({ ...frame, box: null, digits: null })), "wave"), []);
});

test("只在拍摄者的手超出 15% 时拦下首帧和视频", () => {
  assert.equal(filmerHandWidthIssue(null), null);
  assert.equal(filmerHandWidthIssue(15), null);
  assert.equal(filmerHandWidthIssue(15.01), "拍摄者的手：手太大（约占画面宽度 16%，上限 15%）");
  const frame = { t: 0.5, box: [0, 0.8, 0.16, 0.95] as HandFrame["box"], digits: 5, cut: true, arm: false, covers: false };
  assert.deepEqual(filmerHandIssues([frame], "point"), ["拍摄者的手：第 0.5 秒手太大（约占画面宽度 16%，上限 15%）"]);
});
