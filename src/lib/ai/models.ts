// 文字模型选项（TASK-006 / 009）。客户端和服务端共用，不含 Key。
export const AI_MODELS = ["deepseek-flash", "deepseek-v4-pro"] as const;
export type AiModel = (typeof AI_MODELS)[number];
export const DEFAULT_AI_MODEL: AiModel = "deepseek-flash";
export const DEFAULT_STORY_MODEL: AiModel = "deepseek-v4-pro";
export const AI_MODEL_LABELS: Record<AiModel, string> = {
  "deepseek-flash": "DeepSeek Flash（快、便宜）",
  "deepseek-v4-pro": "DeepSeek V4 Pro（更强，较贵）",
};

export interface AiUsage {
  promptTokens: number;
  completionTokens: number;
  /** 命中缓存的输入 token（更便宜） */
  cacheHitTokens?: number;
}

/** DeepSeek 官方价（美元 / 百万 token，高峰价；非高峰减半）：https://api-docs.deepseek.com/quick_start/pricing */
const PRICE: Record<AiModel, { hit: number; miss: number; out: number }> = {
  "deepseek-flash": { hit: 0.006, miss: 0.3, out: 1.2 },
  "deepseek-v4-pro": { hit: 0.044, miss: 1.32, out: 3.96 },
};
/** 高峰：周一到周五 UTC 01:00–04:00、06:00–10:00（中国节假日也是非高峰，这里按高峰算，只会偏高） */
export const isPeak = (at: Date) => {
  const d = at.getUTCDay();
  const h = at.getUTCHours();
  return d >= 1 && d <= 5 && ((h >= 1 && h < 4) || (h >= 6 && h < 10));
};
export function usageUsd(model: AiModel, u: AiUsage, at = new Date()): number {
  const p = PRICE[model] ?? PRICE["deepseek-v4-pro"];
  const hit = Math.min(u.cacheHitTokens ?? 0, u.promptTokens);
  return ((isPeak(at) ? 1 : 0.5) * (hit * p.hit + (u.promptTokens - hit) * p.miss + u.completionTokens * p.out)) / 1e6;
}

export interface AiPublicInfo {
  configured: boolean;
  /** 分镜与测试连接使用 */
  model: AiModel;
  /** 故事内核、提案、剧本、审稿使用 */
  storyModel: AiModel;
  /** 只显示 Key 末 4 位 */
  keyHint: string;
}

/** 监制审稿结果（针对初稿） */
export interface ScriptReview {
  scores: { label: string; score: number }[];
  problems: string[];
}
