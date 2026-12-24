import { test } from "node:test";
import assert from "node:assert/strict";
import { canvasCardStatus, canvasViewportForBounds, cleanCanvas, cleanSeq, mergeCanvas, nodeId, orderFromChain, seqChains } from "@/lib/shorts-canvas";
import type { ShortShot, ShortVideo } from "@/lib/shorts";

const inp = { shotIds: ["a", "b", "c"], frames: { b: ["f1", "f2"] }, familySlots: ["1"], sceneIds: ["s1"] };
const shot = (id: string, stage: ShortShot["stage"], extra: Partial<ShortShot> = {}) =>
  ({ id, stage, hook: undefined, endCard: false, frameJobId: null, ...extra }) as ShortShot;

test("第一次打开：每镜一张卡，产品 / 家庭 / 场景 / 成片各一张，没有连线", () => {
  const c = mergeCanvas(undefined, inp);
  const shots = c.nodes.filter((n) => n.kind === "shot");
  assert.deepEqual(shots.map((n) => n.ref), ["a", "b", "c"]);
  assert.deepEqual(shots.map((n) => n.x), [300, 550, 800]);
  assert.ok(shots[0]!.x >= 260);
  assert.deepEqual(shots.map((n) => n.y), [0, 0, 0]);
  assert.ok(["product", "family:1", "scene:s1", "preview"].every((id) => c.nodes.some((n) => n.id === id)));
  assert.equal(c.nodes.find((n) => n.id === "preview")?.x, 1080);
  assert.equal(c.seq.length, 0);
});

test("嵌入画布视口从左边开始，按内容和容器缩放并保留工具栏空间", () => {
  const bounds = { minX: 10, minY: -40, maxX: 1320, maxY: 590 };
  const viewport = canvasViewportForBounds(bounds, 1200, 700);
  assert.equal(viewport.zoom, Math.max(0.75, Math.min(1, Math.min((1200 - 48) / 1310, (700 - 120) / 630))));
  assert.equal(viewport.x, 24 - bounds.minX * viewport.zoom);
  assert.equal(viewport.y, 80 - bounds.minY * viewport.zoom);
  assert.ok(viewport.x + (bounds.maxX - bounds.minX) * viewport.zoom <= 1200 - 24 + 1e-8);
});

test("嵌入画布视口缩放不低于 75%，并保持左对齐", () => {
  const viewport = canvasViewportForBounds({ minX: 10, minY: 20, maxX: 2010, maxY: 1020 }, 1200, 700);
  assert.equal(viewport.zoom, 0.75);
  assert.equal(viewport.x, 24 - 10 * 0.75);
  assert.equal(viewport.y, 80 - 20 * 0.75);
});

test("位置和连线留着；删掉的镜头、版本去掉，新镜头补在最右边", () => {
  const saved = { nodes: [{ id: "shot:a", kind: "shot" as const, ref: "a", x: 5, y: 7 }, { id: "shot:z", kind: "shot" as const, ref: "z", x: 900, y: 0 }, { id: nodeId("version", "b", "gone"), kind: "version" as const, ref: "b", job: "gone", x: 0, y: 0 }], seq: [{ from: "shot:a", to: "shot:z" }] };
  const c = mergeCanvas(saved, inp);
  assert.deepEqual(c.nodes.find((n) => n.id === "shot:a"), saved.nodes[0]);
  assert.ok(!c.nodes.some((n) => n.ref === "z" || n.job === "gone"));
  assert.equal(c.seq.length, 0);
  assert.equal(c.nodes.find((n) => n.id === "shot:b")!.x, 300);
  assert.equal(c.nodes.find((n) => n.id === "shot:c")!.x, 550);
  assert.equal(c.nodes.find((n) => n.id === "shot:c")!.x - c.nodes.find((n) => n.id === "shot:b")!.x, 250);
});

test("一张卡只有一根进线和一根出线，后连的覆盖；不能绕圈", () => {
  const ids = new Set(["x", "y", "z"]);
  assert.deepEqual(cleanSeq([{ from: "x", to: "y" }, { from: "x", to: "z" }], ids), [{ from: "x", to: "z" }]);
  assert.deepEqual(cleanSeq([{ from: "x", to: "y" }, { from: "y", to: "z" }, { from: "z", to: "x" }], ids), [{ from: "x", to: "y" }, { from: "y", to: "z" }]);
});

test("按连线排顺序，最长的一条在前", () => {
  const st = { nodes: [], seq: [{ from: "c", to: "d" }, { from: "a", to: "b" }, { from: "b", to: "e" }] };
  assert.deepEqual(seqChains(st), [["a", "b", "e"], ["c", "d"]]);
});

test("清洗：不认识的种类和字段丢掉，便签限长", () => {
  const c = cleanCanvas({ nodes: [{ id: "n1", kind: "note", x: 1.4, y: "q", text: "x".repeat(900), evil: 1 }, { id: "n2", kind: "bomb", x: 0, y: 0 }], seq: [{ from: "n1", to: "n9" }] });
  assert.equal(c.nodes.length, 1);
  assert.equal(c.nodes[0].text!.length, 500);
  assert.deepEqual([c.nodes[0].x, c.nodes[0].y], [1, 0]);
  assert.equal(c.seq.length, 0);
});

test("按连线定导出顺序：开头在前、正文全连、片尾在最后、版本要正在用", () => {
  const shots = [{ id: "h", hook: {} }, { id: "a", frameJobId: "fa" }, { id: "b", frameJobId: "fb" }, { id: "e", endCard: true }];
  const nodes = [
    { id: "shot:h", kind: "shot" as const, ref: "h", x: 0, y: 0 },
    { id: "shot:a", kind: "shot" as const, ref: "a", x: 0, y: 0 },
    { id: "shot:b", kind: "shot" as const, ref: "b", x: 0, y: 0 },
    { id: "shot:e", kind: "shot" as const, ref: "e", x: 0, y: 0 },
    { id: "version:a:old", kind: "version" as const, ref: "a", job: "old", x: 0, y: 0 },
    { id: "version:a:fa", kind: "version" as const, ref: "a", job: "fa", x: 0, y: 0 },
  ];
  const go = (c: string[]) => orderFromChain(c, nodes, shots, (id) => `#${id}`);
  assert.deepEqual(go(["shot:h", "shot:b", "version:a:fa", "shot:e"]), { hook: "h", body: ["b", "a", "e"] });
  assert.match((go(["shot:h", "version:a:old", "shot:b", "shot:e"]) as { error: string }).error, /没在用的版本/);
  assert.match((go(["shot:h", "shot:a", "shot:e"]) as { error: string }).error, /#b/);
  assert.match((go(["shot:a", "shot:h", "shot:b", "shot:e"]) as { error: string }).error, /最前面/);
  assert.match((go(["shot:h", "shot:a", "shot:e", "shot:b"]) as { error: string }).error, /片尾/);
  assert.match((go(["shot:a", "shot:b", "shot:e"]) as { error: string }).error, /开头/);
});

test("画布镜头状态：做好、出视频中和任务失败", () => {
  const shots = [shot("done", "accepted"), shot("video", "video_ready"), shot("error", "video_ready"), shot("review", "video_ready")];
  const status = canvasCardStatus(shots, undefined, {
    video: { kind: "video" },
    error: { kind: "video", error: "视频生成超时" },
  });
  assert.deepEqual(status.done, { text: "做好了", tone: "done", button: "看这一镜的视频" });
  assert.deepEqual(status.video, { text: "正在生成视频", tone: "busy", button: "查看这一镜的进度" });
  assert.deepEqual(status.error, { text: "生成遇到问题", tone: "attention", why: "视频生成超时", button: "查看生成问题" });
  assert.deepEqual(status.review, { text: "等你检查视频", tone: "attention", button: "看这一镜的视频" });
});

test("自动制作暂停时只把正文顺序中的第一个未完成镜头标为要人检查", () => {
  const shots = [
    shot("hook", "frame_ready", { hook: { name: "开头" } }),
    shot("body-1", "draft"),
    shot("body-2", "draft"),
    shot("done", "accepted"),
  ];
  const auto = { status: "paused" as const, why: "首帧不对" } as ShortVideo["autopilot"];
  const status = canvasCardStatus(shots, auto, {});
  assert.deepEqual(status["body-1"], { text: "自动制作已暂停", tone: "attention", why: "首帧不对", button: "查看暂停原因" });
  assert.deepEqual(status["body-2"], { text: "还没做", tone: "idle", button: "打开这一镜" });
  assert.deepEqual(status.hook, { text: "等你检查第一张画面", tone: "attention", button: "检查第一张画面" });
  assert.equal(status.done.tone, "done");
});

test("镜头卡状态跳过片尾", () => {
  assert.deepEqual(canvasCardStatus([shot("end", "draft", { endCard: true })], undefined, {}), {});
});

test("空画布生成镜头后，默认成片卡移到镜头后面，手动摆过的卡不动", () => {
  const empty = { shotIds: [], frames: {}, familySlots: [], sceneIds: [] };
  const initial = mergeCanvas(undefined, empty);
  const inputs = { ...empty, shotIds: ["first", "second"] };
  const populated = mergeCanvas(initial, inputs);
  const preview = populated.nodes.find((n) => n.kind === "preview")!;
  const last = populated.nodes.find((n) => n.ref === "second")!;
  assert.ok(preview.x >= last.x + 230);
  const moved = { ...initial, nodes: initial.nodes.map((n) => n.kind === "preview" ? { ...n, x: 42, y: 500 } : n) };
  assert.deepEqual(mergeCanvas(moved, inputs).nodes.find((n) => n.kind === "preview"), { id: "preview", kind: "preview", x: 42, y: 500 });
});
