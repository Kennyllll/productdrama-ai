import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanCanvas, cleanSeq, mergeCanvas, nodeId, orderFromChain, seqChains } from "@/lib/shorts-canvas";

const inp = { shotIds: ["a", "b", "c"], frames: { b: ["f1", "f2"] }, familySlots: ["1"], sceneIds: ["s1"] };

test("第一次打开：每镜一张卡，产品 / 家庭 / 场景 / 成片各一张，没有连线", () => {
  const c = mergeCanvas(undefined, inp);
  assert.deepEqual(c.nodes.filter((n) => n.kind === "shot").map((n) => n.ref), ["a", "b", "c"]);
  assert.ok(["product", "family:1", "scene:s1", "preview"].every((id) => c.nodes.some((n) => n.id === id)));
  assert.equal(c.seq.length, 0);
});

test("位置和连线留着；删掉的镜头、版本去掉，新镜头补在最右边", () => {
  const saved = { nodes: [{ id: "shot:a", kind: "shot" as const, ref: "a", x: 5, y: 7 }, { id: "shot:z", kind: "shot" as const, ref: "z", x: 900, y: 0 }, { id: nodeId("version", "b", "gone"), kind: "version" as const, ref: "b", job: "gone", x: 0, y: 0 }], seq: [{ from: "shot:a", to: "shot:z" }] };
  const c = mergeCanvas(saved, inp);
  assert.deepEqual(c.nodes.find((n) => n.id === "shot:a"), saved.nodes[0]);
  assert.ok(!c.nodes.some((n) => n.ref === "z" || n.job === "gone"));
  assert.equal(c.seq.length, 0);
  assert.ok(c.nodes.find((n) => n.id === "shot:c")!.x > 5);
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
