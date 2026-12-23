import assert from "node:assert/strict";
import { test } from "node:test";
import { watchTrialBudget, type TrialBudget } from "@/lib/trial-budget-poll";

test("试用额度自动读取新账本金额，切回页面会立即同步", async () => {
  const page = Object.assign(new EventTarget(), { hidden: false });
  let ledger = { spent: 1.9, budget: 50 };
  const updated: TrialBudget[] = [];
  const stop = watchTrialBudget(page, async () => ledger, (data) => updated.push(data));
  try {
    await Promise.resolve();
    assert.deepEqual(updated, [{ spent: 1.9, budget: 50 }]);
    ledger = { spent: 2.56, budget: 50 };
    page.hidden = true;
    page.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
    assert.equal(updated.length, 1);
    page.hidden = false;
    page.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
    assert.deepEqual(updated.at(-1), { spent: 2.56, budget: 50 });
  } finally {
    stop();
  }
  page.dispatchEvent(new Event("visibilitychange"));
  await Promise.resolve();
  assert.equal(updated.length, 2);
});

test("停止追踪时不会应用迟到的额度", async () => {
  const page = Object.assign(new EventTarget(), { hidden: false });
  const controller: AbortSignal[] = [];
  let update!: (data: TrialBudget) => void;
  const stop = watchTrialBudget(page, (signal) => {
    controller.push(signal);
    return new Promise((resolve) => { update = resolve; });
  }, () => assert.fail("unexpected update after stop"));
  stop();
  assert.equal(controller[0].aborted, true);
  update({ budget: 50, spent: 2.56 });
  await Promise.resolve();
});
