import assert from "node:assert/strict";
import { test } from "node:test";
import { noviceError } from "@/lib/novice-error";

test("用户能看到下一步，不会看到文件路径或供应商的原始错误", () => {
  assert.equal(noviceError("ENOENT: /home/user/private/file.png"), "没能完成这一步。请稍后再试。");
  assert.equal(noviceError(new Error('HTTP 400: {"error":"没有权限"}')), "没能完成这一步。请稍后再试。");
  assert.equal(noviceError("request timed out", "请点「继续等待」。"), "这一步等了太久，还没完成。请点「继续等待」。");
  assert.equal(noviceError("请先上传清晰的产品照片"), "请先上传清晰的产品照片");
});
