import assert from "node:assert/strict";
import test from "node:test";
import { isStaleActionError, isStaleActionResponse } from "@/lib/stale-action";

test("识别当前和旧版服务操作过期错误，不误判普通出错", () => {
  assert.equal(isStaleActionError(new Error('Server Action "id" was not found on the server.')), true);
  assert.equal(isStaleActionError(new Error("Failed to find Server Action. This request might be from an older or newer deployment.")), true);
  assert.equal(isStaleActionError(new Error("Failed to fetch")), false);
});

test("只识别明确标记过期的服务操作响应", () => {
  const action = new Headers({ "next-action": "id" });
  const missing = new Headers({ "x-nextjs-action-not-found": "1" });
  assert.equal(isStaleActionResponse(action, missing), true);
  assert.equal(isStaleActionResponse(action, new Headers()), false);
  assert.equal(isStaleActionResponse(new Headers(), missing), false);
});
