import { test } from "node:test";
import assert from "node:assert/strict";
import { mentionsKid } from "@/lib/shorts-sync";

test("「kid's bedroom」「儿童房」是房间，不算画面里有孩子；真写了孩子才算", () => {
  assert.ok(!mentionsKid("Bright kid's bedroom with toys on the floor"));
  assert.ok(!mentionsKid("在儿童房里，地上有孩子的玩具"));
  assert.ok(mentionsKid("A kid rides the bike"));
  assert.ok(mentionsKid("小孩骑在车上"));
});
