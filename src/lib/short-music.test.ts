import { test } from "node:test";
import assert from "node:assert/strict";
import { musicMix, musicSeconds, musicUsd } from "@/lib/short-music";

test("配乐价格按每分钟 $0.15，向上取到分", () => {
  assert.equal(musicUsd(12), 0.03);
  assert.equal(musicUsd(60), 0.15);
  assert.equal(musicUsd(3), 0.01);
});

test("配乐比成片多 1 秒，至少 3 秒", () => {
  assert.equal(musicSeconds({ shots: [], exportHooks: [] }), 3);
});

test("混音剪成成片长度，结尾淡出，有原声时配乐更小声", () => {
  const m = musicMix(11, false);
  assert.match(m, /atrim=0:11\.00/);
  assert.match(m, /afade=t=out:st=9\.80:d=1\.20/);
  assert.match(m, /volume=0\.6/);
  assert.match(musicMix(11, true), /volume=0\.3/);
});

test("播放速度：正文镜头加速后成片变短，开头不加速，最多 1.5 倍", async () => {
  const { finalSeconds, shotLen } = await import("@/lib/shorts");
  const body = { useSeconds: 6, speed: 1.3 } as never;
  assert.equal(shotLen(body), 4.6);
  assert.equal(shotLen({ useSeconds: 5, speed: 3 } as never), 3.3);
  assert.equal(shotLen({ useSeconds: 5, speed: 1.3, hook: { name: "x" } } as never), 5);
  assert.equal(finalSeconds({ shots: [{ id: "h", useSeconds: 5, hook: { name: "x" } }, { id: "b", useSeconds: 6, speed: 1.3 }] } as never), 9.6);
});
