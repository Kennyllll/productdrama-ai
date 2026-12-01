import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyBible } from "@/lib/mock/demo";
import { gapsText, guessAge, productGaps } from "@/lib/product-readiness";
import type { LocalProduct } from "@/lib/types";

const filled: LocalProduct = {
  name: "测试三轮车",
  category: "儿童三轮车",
  sellingPoints: ["可折叠"],
  bible: emptyBible.map((f) => ({ ...f, value: f.key === "age" ? "1–3 岁" : "测试值", needsConfirmation: !["color-main", "size", "age"].includes(f.key) })),
};

test("产品资料齐了才能建短视频", () => {
  assert.deepEqual(productGaps(filled, ["正面", "左侧", "背面", "右侧"], false), []);
  assert.deepEqual(productGaps(filled, [], true), []);
  const g = productGaps({ ...filled, name: "" }, ["正面"], false);
  assert.deepEqual(g.map((x) => x.step), [1, 2]);
  assert.match(gapsText(g), /左侧、背面、右侧照/);
});

test("必须确认的细节：没填或没勾都算缺", () => {
  const bible = filled.bible.map((f) => (f.key === "size" ? { ...f, value: "" } : f.key === "age" ? { ...f, needsConfirmation: true } : f));
  const g = productGaps({ ...filled, bible }, [], true);
  assert.equal(g.length, 1);
  assert.match(g[0].text, /尺寸、适用年龄/);
  assert.equal(productGaps(null, [], false)[0].step, 1);
});

test("旧产品缺年龄：从类目「2–5 岁」猜出建议，新建短视频旁边直接确认", () => {
  assert.equal(guessAge({ category: "儿童出行 / 平衡车（2–5 岁）", sellingPoints: [] }), "2–5 岁");
  assert.equal(guessAge({ category: "平衡车", sellingPoints: [] }), "");
  const bible = filled.bible.map((f) => (f.key === "age" ? { ...f, value: "需用户提供", needsConfirmation: true } : f));
  const g = productGaps({ ...filled, category: "平衡车（2–5 岁）", bible }, [], true);
  assert.deepEqual(g[0].fields, [{ key: "age", label: "适用年龄", value: "2–5 岁" }]);
});

test("没填的主色、尺寸、年龄：平台先按资料和 3D 模型猜好", () => {
  const p = {
    name: "KRIDDO TC003 儿童三轮车",
    category: "儿童三轮车",
    sellingPoints: [],
    bible: [
      { key: "geometry", label: "关键几何", value: "T 形车把，黑色把手；白色车把立管", needsConfirmation: true },
      { key: "material", label: "材质", value: "钢制车架（白色烤漆），PP 塑料座椅", needsConfirmation: false },
      { key: "color-main", label: "主色", value: "", needsConfirmation: true },
      { key: "size", label: "尺寸", value: "", needsConfirmation: true },
      { key: "age", label: "适用年龄", value: "", needsConfirmation: true },
    ],
  } as unknown as LocalProduct;
  const f = productGaps(p, [], true, 67.4).find((g) => g.step === 4)!.fields!;
  const v = Object.fromEntries(f.map((x) => [x.key, x.value]));
  assert.equal(v["color-main"], "白色车身");
  assert.match(v.size, /67 cm/);
  assert.equal(v.age, "1–3 岁");
});
