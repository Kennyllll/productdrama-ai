import { test } from "node:test";
import assert from "node:assert/strict";
import { afterLogoLock, isLogoIssue, trimAdvice } from "./video-trim";

const s = { trimStart: 0, useSeconds: 3, genSeconds: 4 };

test("问题在成片用的秒数以后：算通过，写明剪掉了", () => {
  const a = trimAdvice(["第 3.5 秒起：三轮车骑出画面右边"], s);
  assert.equal(a.keep.length, 0);
  assert.match(a.note, /剪掉/);
});

test("用的那段有问题、往前挪能避开：自动改 trimStart", () => {
  const a = trimAdvice(["第 3.5 秒起：车头出画"], { ...s, trimStart: 1 });
  assert.equal(a.trimStart, 0);
  assert.equal(a.keep.length, 0);
});

test("挪不开但缩短能避开：直接改成只用前几秒", () => {
  const a = trimAdvice(["第 2 秒起：车头出画"], s);
  assert.equal(a.useSeconds, 2);
  assert.equal(a.keep.length, 0);
  assert.match(a.note, /已自动改成只用前 2 秒/);
});

test("缩到太短、切镜点之前或没写时间：不动，问题留着", () => {
  assert.equal(trimAdvice(["第 1 秒起：车头出画"], s).keep.length, 1);
  assert.equal(trimAdvice(["第 2 秒起：车头出画"], { ...s, hookCut: 1.8 }).useSeconds, 3);
  assert.equal(trimAdvice(["Logo 变了"], s).keep.length, 1);
});

test("字标贴回去以后：只为字标剪掉的秒数还回来", () => {
  const logo = "第 1.5 秒起：车架斜管上的 KRIDDO 字标变成其他字母，后续帧中持续变化。";
  const c = { pass: true, issues: [], cut: [logo], note: "已自动改成只用前 1.5 秒", before: { useSeconds: 5, trimStart: 0 } };
  const r = afterLogoLock(c, { trimStart: 0, useSeconds: 1.5, genSeconds: 6 })!;
  assert.equal(r.useSeconds, 5);
  assert.equal(r.check.pass, true);
  assert.equal(r.check.cut, undefined);
  // 还有别的问题：按那个问题剪
  const r2 = afterLogoLock({ pass: false, issues: [], cut: [logo, "第 3 秒起：前轮变形"], before: { useSeconds: 5, trimStart: 0 } }, { trimStart: 0, useSeconds: 1.5, genSeconds: 6 })!;
  assert.equal(r2.useSeconds, 3);
  assert.deepEqual(r2.check.cut, ["第 3 秒起：前轮变形"]);
  assert.equal(isLogoIssue("第 2 秒起：车把变形，字标也糊了"), false);
  assert.equal(afterLogoLock({ pass: false, issues: ["第 2 秒起：前轮变形"] }, { trimStart: 0, useSeconds: 5, genSeconds: 6 }), null);
});
