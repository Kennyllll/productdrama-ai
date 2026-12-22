import { BRAND_REDO, HAND_REDO, RULE1_REDO, type GenJob, type ShortShot, type ShortVideoData } from "@/lib/shorts";

export interface Autopilot {
  status: "running" | "paused" | "done";
  approvedUsd: number;
  capUsd: number;
  startSpent: number;
  tries: Record<string, { frame: number; video: number }>;
  why?: string;
  notes: string[];
  at: string;
}

export type AutoStep =
  | { do: "confirm"; shotId: string }
  | { do: "frame"; shotId: string; reason: string }
  | { do: "frame_ok"; shotId: string; force: boolean; note: string }
  | { do: "video"; shotId: string; reason: string }
  | { do: "accept"; shotId: string; force: boolean; note: string }
  | { do: "wait" }
  | { do: "music" }
  | { do: "export" }
  | { do: "done" }
  | { do: "pause"; why: string };

type AutoVideo = Pick<ShortVideoData, "shots" | "music"> & { hasCurrentExport?: boolean };

export interface AutopilotEstimate {
  items: { label: string; usd: number }[];
  total: number;
  cap: number;
}

export interface AutopilotPrices {
  frameUsd: (shot: ShortShot) => number;
  videoUsd: (shot: ShortShot) => number;
  musicUsd: number;
  storyCheckUsd?: number;
  visualCheckUsd?: (kind: "frame" | "video") => number;
}

const issueText = (issues: string[]) => issues.join("；");
const reasonText = (issues: string[]) => {
  const text = issueText(issues);
  return text.length >= 4 ? text : `${text}，请重出`;
};
const currentFrameCheck = (shot: ShortShot) =>
  shot.frameCheck?.jobId === shot.frameJobId ? shot.frameCheck : undefined;
const currentVideoCheck = (shot: ShortShot) =>
  shot.videoCheck?.jobId === shot.videoJobId ? shot.videoCheck : undefined;

export function nextAutoStep(v: AutoVideo, jobs: GenJob[], ap: Autopilot): AutoStep {
  const shots = [...v.shots.filter((s) => !s.hook), ...v.shots.filter((s) => s.hook)];
  const shot = shots.find((s) => !s.endCard && s.stage !== "accepted");
  if (!shot) {
    if (!v.music) return { do: "music" };
    return v.hasCurrentExport ? { do: "done" } : { do: "export" };
  }

  const mine = jobs.filter((j) => j.shotId === shot.id);
  if (mine.some((j) => j.status === "unknown"))
    return { do: "pause", why: "上次提交结果不确定，可能已经扣费：先查清楚，再继续" };
  if (mine.some((j) => j.status === "submitting" || j.status === "submitted")) return { do: "wait" };

  const tries = ap.tries[shot.id] ?? { frame: 0, video: 0 };
  const number = v.shots.indexOf(shot) + 1;
  const label = shot.hook ? "开头" : `#${number}`;

  if (shot.stage === "draft") {
    if (shot.hook?.scene !== "car" && !shot.compFile)
      return { do: "pause", why: `${label}${shot.hook ? "" : " "}的 3D 还没摆好：点「开始做」会先自动摆 3D` };
    return { do: "confirm", shotId: shot.id };
  }

  if (shot.stage === "comp_ok") return { do: "frame", shotId: shot.id, reason: tries.frame ? "自动重出首帧" : "" };

  if (shot.stage === "frame_ready") {
    const check = currentFrameCheck(shot);
    if (!check) return { do: "wait" };
    if (check.pass) return { do: "frame_ok", shotId: shot.id, force: false, note: "" };
    if (check.failed) {
      return {
        do: "frame_ok",
        shotId: shot.id,
        force: false,
        note: `#${number}：看图检查没做成，自动通过了（${issueText(check.issues)}）`,
      };
    }

    const issues = [...new Set([...(check.issues ?? []), ...(check.product ?? [])])];
    const productMismatch = !!check.product?.length;
    const otherBrand = issues.some((x) => x.startsWith("别家商标："));
    if (productMismatch || otherBrand) {
      if (tries.frame >= 2) {
        return {
          do: "pause",
          why: productMismatch
            ? "车和实物对不上，重出 2 次还不行，要你看一眼"
            : "衣服或鞋上有别家商标，重出 2 次还不行，要你看一眼",
        };
      }
      const reason = productMismatch ? `${RULE1_REDO}：${reasonText(issues)}` : `${BRAND_REDO}：${reasonText(issues)}`;
      return { do: "frame", shotId: shot.id, reason };
    }
    if (issues.some((x) => x.startsWith(`${HAND_REDO}：`))) {
      if (tries.frame >= 2)
        return { do: "pause", why: `${label}${shot.hook ? "" : " "}的拍摄者的手首帧重出 2 次还不对（太大或不自然）：要你看一眼` };
      return { do: "frame", shotId: shot.id, reason: `${HAND_REDO}：${reasonText(issues)}` };
    }
    if (issues.length) {
      if (tries.frame < 1) return { do: "frame", shotId: shot.id, reason: reasonText(issues) };
      return { do: "frame_ok", shotId: shot.id, force: true, note: `自动通过：${issueText(issues)}` };
    }
    return { do: "frame_ok", shotId: shot.id, force: true, note: "自动通过：检查发现问题，但没有列出具体内容" };
  }

  if (shot.stage === "frame_ok") {
    return { do: "video", shotId: shot.id, reason: tries.video ? "自动重出视频" : "" };
  }

  if (shot.stage === "video_ready") {
    const check = currentVideoCheck(shot);
    if (!check) return { do: "wait" };
    const issues = check.issues ?? [];
    if (issues.some((x) => x.startsWith(`${HAND_REDO}：`))) {
      if (tries.video < 2) return { do: "video", shotId: shot.id, reason: `${HAND_REDO}：${reasonText(issues)}` };
      return {
        do: "pause",
        why: `${label}${shot.hook ? "" : " "}的拍摄者的手重出 2 次还不对（手指数或挥手）：要你看一眼`,
      };
    }
    if (check.pass || check.failed) {
      return {
        do: "accept",
        shotId: shot.id,
        force: false,
        note: check.failed ? `#${number}：视频检查没做成，自动采用了（${issueText(check.issues)}）` : "",
      };
    }
    if (tries.video < 1) return { do: "video", shotId: shot.id, reason: reasonText(issues) };
    return { do: "accept", shotId: shot.id, force: true, note: `自动采用：${issueText(issues)}` };
  }

  return { do: "pause", why: shot.hook ? "开头当前状态不认识，要你看一眼" : `#${number} 当前状态不认识，要你看一眼` };
}

export function estimateAutopilot(
  v: Pick<ShortVideoData, "shots" | "music">,
  _jobs: GenJob[],
  prices: AutopilotPrices,
): AutopilotEstimate {
  const items: AutopilotEstimate["items"] = [];
  let checks = 0;
  for (const [index, shot] of v.shots.entries()) {
    if (shot.endCard || shot.stage === "accepted") continue;
    const label = shot.hook ? "开头" : `#${index + 1}`;
    if (!shot.frameJobId || !["frame_ok", "video_ready", "accepted"].includes(shot.stage)) {
      const usd = prices.frameUsd(shot);
      items.push({ label: `${label} 出图 $${usd.toFixed(2)}`, usd });
      checks += prices.visualCheckUsd?.("frame") ?? 0;
    }
    const usd = prices.videoUsd(shot);
    items.push({ label: `${label} 出视频 $${usd.toFixed(2)}`, usd });
    checks += prices.visualCheckUsd?.("video") ?? 0;
  }
  if (checks) items.push({ label: "自动检查画面（预估）", usd: checks });
  if (prices.storyCheckUsd) items.push({ label: "剧本检查（预估）", usd: prices.storyCheckUsd });
  if (!v.music) items.push({ label: `配乐 $${prices.musicUsd.toFixed(2)}`, usd: prices.musicUsd });

  const total = Math.round(items.reduce((sum, item) => sum + item.usd, 0) * 100) / 100;
  const cap = Math.ceil((total * 1.4 - 1e-9) * 10) / 10;
  return { items, total, cap: Math.round(cap * 10) / 10 };
}
