// 试用版（给老板 / 客户试用的固定链接）：只开放一个产品的短视频、费用和产品资料。纯函数，middleware 和页面都能用
export const TRIAL_COOKIE = "pd_trial";

/** 试用版首页：这个产品的短视频列表 */
export const trialHome = () => "/make";

/** 试用版里能打开的地址；其他地址一律送回首页 */
export function trialAllowed(pathname: string, projectId: string): boolean {
  if (pathname.startsWith("/api/")) return true;
  if (pathname === "/" || pathname === "/make") return true;
  const base = `/projects/${projectId}`;
  return [`${base}/shorts`, `${base}/ledger`, `${base}/product`].some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
