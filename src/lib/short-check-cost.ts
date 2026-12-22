export const STORY_CHECK_USD = 0.15;
export const TEXT_EDIT_USD = 0.01;

export const visualCheckUsd = (kind: "frame" | "video" | "scene") =>
  kind === "frame" ? 0.15 : kind === "video" ? 0.05 : 0;

export const approvedPriceMatches = (approved: number, current: number) =>
  Number.isFinite(approved) && Math.abs(approved - current) < 0.0005;
