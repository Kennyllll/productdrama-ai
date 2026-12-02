import { test } from "node:test";
import assert from "node:assert/strict";
import { canConfirm, clauses, photoChecked, toPhotoCheck } from "./bible-photo-check";
import type { ProductBibleField } from "./types";

const geo = (value: string, extra: Partial<ProductBibleField> = {}): ProductBibleField => ({ key: "geometry", label: "关键几何", value, needsConfirmation: true, ...extra });

test("产品资料确认前要对照实物照：对不上的句子标出来，给 AI 改好的写法", () => {
  const v = "三个轮子；立管向后弯向座椅；前筐在车头";
  assert.deepEqual(clauses(v), ["三个轮子", "立管向后弯向座椅", "前筐在车头"]);
  const c = toPhotoCheck(v, [
    { verdict: "match", why: "", fix: "" },
    { verdict: "wrong", why: "照片上立管顶部往车头方向弯", fix: "[关键几何] 立管顶部往车头方向弯。" },
    { verdict: "unseen", why: "", fix: "" },
  ], "t");
  assert.equal(c.ok, false);
  assert.deepEqual(c.bad.map((b) => b.text), ["立管向后弯向座椅"]);
  assert.equal(c.fixed, "三个轮子；立管顶部往车头方向弯；前筐在车头");
  const f = geo(v, { photoCheck: c });
  assert.equal(photoChecked(f), false);
  assert.equal(canConfirm(f, v), false);
  assert.equal(canConfirm(f, c.fixed!), true);
  assert.equal(canConfirm(f, "随便改一句"), false);
});

test("对得上的才能勾确认；原来确认过没改的不拦；别的项不用对照", () => {
  const v = "三个轮子";
  const ok = geo(v, { photoCheck: toPhotoCheck(v, [{ verdict: "match", why: "", fix: "" }], "t") });
  assert.equal(canConfirm(ok, v), true);
  assert.equal(canConfirm(ok, "两个轮子"), false);
  assert.equal(canConfirm(geo(v), v), false);
  assert.equal(canConfirm(geo(v, { needsConfirmation: false }), v), true);
  assert.equal(canConfirm(geo(v, { needsConfirmation: false }), "两个轮子"), false);
  assert.equal(canConfirm({ key: "size", label: "尺寸", value: "", needsConfirmation: true }, "80cm"), true);
});
