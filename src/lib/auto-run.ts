// 一键摆好：逐镜自动摆、修、存的进度。存在 sessionStorage，在视频页和 3D 页之间传
export const AUTO_RUN = "pd-auto";

export interface AutoRun {
  videoId: string;
  ids: string[];
  /** 正在摆的镜头 */
  cur: string;
  labels: Record<string, string>;
  /** 每镜修完还剩的问题 */
  probs: Record<string, string[]>;
  /** 存好以后顺手确认构图 */
  confirm: boolean;
  /** 同角度产品图没存上时已经自动重跑过一次 */
  retried?: boolean;
  /** 摆好构图后接着打开整条报价 */
  autopilot?: boolean;
  back: string;
  at: number;
}

export function readAutoRun(videoId?: string): AutoRun | null {
  try {
    const r = JSON.parse(sessionStorage.getItem(AUTO_RUN) ?? "null") as AutoRun | null;
    return r && (!videoId || r.videoId === videoId) ? r : null;
  } catch {
    return null;
  }
}

export const saveAutoRun = (r: AutoRun) => sessionStorage.setItem(AUTO_RUN, JSON.stringify(r));

let leaving = false;
/** 这一镜存完（或存失败）：记下问题，打开下一镜；最后一镜存完回视频页。不在一键流程里返回 false */
export function autoNext(videoId: string, shot: string, error?: string): boolean {
  const run = readAutoRun(videoId);
  if (!run) return false;
  if (leaving) return true;
  leaving = true;
  const id = run.ids.includes(shot) ? shot : run.cur;
  if (error) run.probs[id] = [`没能自动保存：${error}`];
  const nxt = run.ids[run.ids.indexOf(id) + 1];
  if (nxt) run.cur = nxt;
  saveAutoRun(run);
  if (nxt) window.location.href = `?shot=${nxt}&capture=1&run=${Date.now()}`;
  // 视频页里的小窗：做完告诉视频页；单独打开的 3D 页：回视频页
  else if (window.parent !== window) window.parent.postMessage({ type: "pd-auto-done" }, window.location.origin);
  else window.location.href = `${run.back}?autoDone=1`;
  return true;
}

/** 3D 页修完还剩的问题记到进度里 */
export function autoProblems(shot: string, problems: string[]) {
  const run = readAutoRun();
  if (!run || !run.ids.includes(shot) || run.probs[shot]?.some((p) => p.startsWith("没能自动保存"))) return;
  run.probs[shot] = problems;
  saveAutoRun(run);
}
