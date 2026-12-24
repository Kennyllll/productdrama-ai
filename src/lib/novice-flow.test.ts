import assert from "node:assert/strict";
import { test } from "node:test";
import { noviceHref, noviceStep } from "./novice-flow";

test("the default step is product selection; steps 2 and 3 need a valid video", () => {
  assert.equal(noviceStep("2", false), 1);
  assert.equal(noviceStep("3", true), 3);
  assert.equal(noviceStep("4", true), 1);
  assert.equal(noviceHref("a", "b", 2, "c #"), "/make?product=a&video=b&step=2&shot=c+%23");
});
