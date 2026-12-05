import { test } from "node:test";
import assert from "node:assert/strict";
import { ctaKeyword, lineTempo, maxWords, soundMix, voiceSlots, voiceUsd, wordCount } from "@/lib/short-voice";

test("人声价格按每 1000 个字母 $0.08，向上取到分，最少 $0.01", () => {
  assert.equal(voiceUsd(150), 0.02);
  assert.equal(voiceUsd(10), 0.01);
  assert.equal(voiceUsd(1000), 0.08);
});

test("人声分段：开头连切镜第二段算一段，正文每镜一段，按加快后的秒数", () => {
  const v = { shots: [
    { id: "h", useSeconds: 3, speed: 1, hook: { name: "a" } },
    { id: "h2", useSeconds: 1.5, speed: 1, hook: { name: "a2", partOf: "h" } },
    { id: "b", useSeconds: 6, speed: 1.2 },
    { id: "e", useSeconds: 2, endCard: true },
  ] } as never;
  assert.deepEqual(voiceSlots(v), [{ shotId: "h", seconds: 4.5, hook: true }, { shotId: "b", seconds: 5, hook: false }]);
  assert.equal(maxWords(5), 13);
  assert.equal(wordCount("  Comment BIKE for  the link. "), 5);
});

test("人声说不完稍微加快，最多 1.25 倍；混音把每句放到开始时间、配乐压低", () => {
  assert.equal(lineTempo(2, 3), 1);
  assert.equal(lineTempo(3, 2.6), 1.2);
  assert.equal(lineTempo(5, 2), 1.25);
  const f = soundMix({ total: 11, voiced: false, music: true, lines: [{ start: 0.15, tempo: 1 }, { start: 3, tempo: 1.2 }] });
  assert.match(f, /\[1:a\].*volume=0\.2/);
  assert.match(f, /\[2:a\].*adelay=150\|150/);
  assert.match(f, /\[3:a\].*atempo=1\.2,adelay=3000\|3000/);
  assert.match(f, /amix=inputs=4/);
});

test("从字幕里找留言关键词", () => {
  assert.equal(ctaKeyword(["POV: Dad surprised you", "Comment BIKE for the link."]), "BIKE");
  assert.equal(ctaKeyword(["comment “ride” and I'll send it"]), "RIDE");
  assert.equal(ctaKeyword(["Comment below!"]), null);
  assert.equal(ctaKeyword(["no cta"]), null);
});
