export function noviceError(error: unknown, next = "请稍后再试。"): string {
  const message = (error instanceof Error ? error.message : typeof error === "string" ? error : "").trim();
  if (/Failed to find Server Action|older or newer deployment/i.test(message)) return "应用刚刚更新了。请刷新页面，再继续操作。";
  if (/^(?:Error: )?(?:ENOENT|EACCES|SQLITE_|TypeError|SyntaxError|ReferenceError)|https?:\/\/|\bat .*:\d+:\d+|[{]["']/i.test(message)) {
    return `没能完成这一步。${next}`;
  }
  if (/[\u3400-\u9fff]/u.test(message)) {
    return /请|再试|重试|先|继续等待|去.*上传|换.*后/.test(message) ? message : `${message.replace(/[。；]$/, "")}。${next}`;
  }
  if (/timed? ?out|timeout/i.test(message)) return `这一步等了太久，还没完成。${next}`;
  if (/network|fetch|connection/i.test(message)) return "连不上服务。请检查网络后再试。";
  return `没能完成这一步。${next}`;
}
