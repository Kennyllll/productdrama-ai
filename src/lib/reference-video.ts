export const REFERENCE_VIDEO_MODEL = "bytedance/seedance-2.5/reference-to-video";
export const REFERENCE_VIDEO_RESOLUTION = "480p";
// 480p with video input: https://open.higgsfield.ai/models/bytedance/seedance-2.5/reference-to-video/playground
const LIST_USD_PER_SECOND = 0.1387;

export function referenceVideoPrice(usd: number, seconds: number) {
  return Number.isFinite(usd) && usd > 0
    ? { unit: usd / seconds, label: "Higgsfield 实时报价" }
    : { unit: LIST_USD_PER_SECOND, label: "Higgsfield 公示价（暂未返回实时报价，实际扣费可能不同）" };
}

export function referenceVideoInput(prompt: string, image: string, video: string, duration: number, aspect: "9:16" | "16:9", audio: boolean) {
  return {
    prompt, image_urls: [image], video_urls: [video], duration,
    resolution: REFERENCE_VIDEO_RESOLUTION, aspect_ratio: aspect, generate_audio: audio,
  };
}
