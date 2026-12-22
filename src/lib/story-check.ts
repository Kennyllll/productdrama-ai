// 剧本对账（纯函数）：出首帧前，大脑 K3 拿每一镜的文字对照产品资料、绑定的家庭、节日和开头。
// 这里只放不调模型的部分：哪些文字要对账、改过没有、哪一镜被拦、K3 返回的问题怎么收。
import type { ShortShot, ShortVideoData, StoryIssue, StoryIssueKind } from "@/lib/shorts";

export const STORY_FIELDS = ["caption", "description", "camera", "productNote", "framePrompt", "motionPrompt"] as const;
export type StoryField = (typeof STORY_FIELDS)[number];

export const STORY_KIND: Record<StoryIssueKind, string> = {
  feature: "写了产品没有的功能",
  negative: "在说产品的缺点",
  holiday: "节日对不上",
  people: "人物对不上",
  continuity: "开头和正片接不上",
};

type V = Pick<ShortVideoData, "shots" | "theme" | "themeText" | "families" | "storyCheck">;

export const storyLabel = (v: Pick<ShortVideoData, "shots">, s: Pick<ShortShot, "id" | "beat" | "hook">) => {
  const i = v.shots.findIndex((x) => x.id === s.id);
  return s.hook ? `开头「${s.hook.name}」` : `#${i + 1}${s.beat ? ` ${s.beat}` : ""}`;
};

export function unifyScenePlan(
  shots: Pick<ShortShot, "id" | "stage" | "scene" | "hook" | "endCard" | "scenePinned">[],
): { shotId: string; sceneId: string }[] {
  const eligible = shots.filter((s) => !s.hook?.selfie && !s.endCard && s.scene?.id);
  if (!eligible.length) return [];
  const counts = new Map<string, number>();
  for (const s of eligible) {
    const id = s.scene!.id;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const max = Math.max(...counts.values());
  const target = eligible.find((s) => counts.get(s.scene!.id) === max)?.scene?.id;
  if (!target) return [];
  return shots.flatMap((s) =>
    s.stage === "draft" && !s.scenePinned && !s.hook?.selfie && !s.endCard && s.scene?.id !== target
      ? [{ shotId: s.id, sceneId: target }]
      : [],
  );
}

/** 剧本指纹：任何一镜的文字、节日或家庭改了，上次的对账就作废 */
export function storyHash(v: V): string {
  const src = JSON.stringify([v.theme ?? "", v.themeText ?? "", v.families ?? {}, v.shots.map((s) => [s.id, ...STORY_FIELDS.map((k) => s[k] ?? "")])]);
  let h = 5381;
  for (let i = 0; i < src.length; i++) h = ((h << 5) + h + src.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export const storyStale = (v: V) => !v.storyCheck || !!v.storyCheck.error || v.storyCheck.hash !== storyHash(v);

export const storyNeedsAutoFix = (v: V) => storyStale(v) || v.shots.some((s) =>
  !s.endCard && s.stage !== "accepted" &&
  storyBlockIssues(v, s.id, ["frame_ok", "video_ready"].includes(s.stage) ? "video" : "frame").length > 0,
);

export function storyRecovery(v: V, shotId?: string, error?: string): "repair" | "check" | null {
  if (!storyStale(v) && v.storyCheck!.issues.some((issue) => !shotId || issue.shotId === shotId)) return "repair";
  if (/^(?:剧本对账|剧本文字)/.test(error ?? "")) return "check";
  return null;
}

/** 这一镜还有没解决的剧本问题：出首帧 / 视频前拦住（空 = 放行） */
/** 出视频（首帧已经有了）只看动作提示词和字幕里的问题 */
export function storyBlockIssues(v: V, shotId: string, kind: "frame" | "video" = "frame"): StoryIssue[] {
  if (storyStale(v)) return [];
  const s = v.shots.find((x) => x.id === shotId);
  if (!s) return [];
  return v.storyCheck!.issues.filter((i) => i.shotId === shotId && (kind === "frame" || !s || !i.quote || s.motionPrompt.includes(i.quote) || s.caption.includes(i.quote)));
}

export function storyBlock(v: V, shotId: string, kind: "frame" | "video" = "frame"): string {
  const s = v.shots.find((x) => x.id === shotId);
  if (!s) return "";
  const mine = storyBlockIssues(v, shotId, kind);
  if (!mine.length) return "";
  const label = storyLabel(v, s);
  return `${label}：${mine.map((i) => i.why.replace(/[。.]+$/, "")).join("；")}。还没出图，没花出图的钱`;
}

/** 收 K3 返回的问题：只留存在的镜头、认识的种类，原话和原因截短 */
export function parseStoryIssues(raw: unknown, v: Pick<ShortVideoData, "shots">): StoryIssue[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set(v.shots.map((s) => s.id));
  const out: StoryIssue[] = [];
  for (const x of raw.slice(0, 30)) {
    const o = (x ?? {}) as Record<string, unknown>;
    const shotId = typeof o.shotId === "string" ? o.shotId : "";
    const kind = o.kind as StoryIssueKind;
    const why = typeof o.why === "string" ? o.why.trim() : "";
    if (!ids.has(shotId) || !(kind in STORY_KIND) || !why) continue;
    out.push({ shotId, kind, quote: typeof o.quote === "string" ? o.quote.trim().slice(0, 160) : "", why: why.slice(0, 200) });
  }
  return out;
}

/** 一条问题的身份：镜头 + 种类 + 原话 */
export function storyKey(i: Pick<StoryIssue, "shotId" | "kind" | "quote">): string {
  return `${i.shotId}|${i.kind}|${i.quote.trim().toLowerCase()}`;
}

/** 去掉用户点过「不用管」的问题；K3 每次引的原话长短不一，互相包含也算同一条 */
export function dropIgnored(issues: StoryIssue[], ignore: string[] | undefined): StoryIssue[] {
  if (!ignore?.length) return issues;
  const keys = ignore.map((k) => {
    const [shotId, kind, ...q] = k.split("|");
    return { shotId, kind, quote: q.join("|") };
  });
  return issues.filter((i) => {
    const q = i.quote.trim().toLowerCase();
    return !keys.some((k) => k.shotId === i.shotId && k.kind === i.kind && (k.quote === q || (!!k.quote && !!q && (k.quote.includes(q) || q.includes(k.quote)))));
  });
}

/** K3 给的改写：普通对账改草稿的全部文字、制作中的字幕；all=true（一键改掉）也改已采用镜头文字 */
export function storyRewrites(
  raw: unknown,
  v: Pick<ShortVideoData, "shots">,
  issues: StoryIssue[],
  all = false,
): { shotId: string; fields: Partial<Record<StoryField, string>>; changes: { quote: string; now: string }[] }[] {
  if (!Array.isArray(raw)) return [];
  const bad = new Set(issues.map((i) => i.shotId));
  const lim: Record<StoryField, number> = { caption: 160, description: 600, camera: 200, productNote: 300, framePrompt: 2000, motionPrompt: 1000 };
  return raw.flatMap((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    const s = v.shots.find((y) => y.id === o.shotId);
    if (!s || !bad.has(s.id) || (!all && s.stage === "accepted")) return [];
    const captionOnly = !all && s.stage !== "draft";
    const fields: Partial<Record<StoryField, string>> = {};
    for (const k of STORY_FIELDS) {
      if ((!captionOnly || k === "caption") && typeof o[k] === "string" && (o[k] as string).trim()) {
        fields[k] = (o[k] as string).trim().slice(0, lim[k]);
      }
    }
    if (captionOnly && !fields.caption) return [];
    const changes = (Array.isArray(o.changes) ? o.changes : []).flatMap((c) => {
      const x = (c ?? {}) as Record<string, unknown>;
      return typeof x.quote === "string" && typeof x.now === "string" ? [{ quote: x.quote.trim().slice(0, 160), now: x.now.trim().slice(0, 160) }] : [];
    });
    return Object.keys(fields).length ? [{ shotId: s.id, fields, changes }] : [];
  });
}
