import assert from "node:assert/strict";
import { test } from "node:test";
import { trialAllowed, trialHome } from "@/lib/trial-path";

const P = "086ab110-5985-4322-9050-f114759ff79f";

test("试用版只开放这个产品的短视频、费用、产品资料和接口", () => {
  assert.equal(trialHome(), "/make");
  assert.ok(trialAllowed("/make", P));
  assert.ok(trialAllowed("/", P));
  for (const p of [`/projects/${P}/shorts`, `/projects/${P}/shorts/abc/set`, `/projects/${P}/ledger`, `/projects/${P}/product/models/m1`, "/api/shorts/x"]) assert.ok(trialAllowed(p, P), p);
  for (const p of ["/dashboard", "/settings", "/logs", "/trash", "/families", "/hooks", `/projects/${P}`, `/projects/${P}/script`, `/projects/${P}/shortsx`, "/projects/other/shorts"]) assert.ok(!trialAllowed(p, P), p);
});
