import { VIDEO_MAX_SEC, VIDEO_MIN_SEC, type ShortShot } from "@/lib/shorts";

export type NoviceShot = { beat: string; description: string; useSeconds: number; caption: string };
export const MAX_NOVICE_SHOTS = 16;

export function draftNoviceShots(shots: NoviceShot[], id: () => string): ShortShot[] {
  if (!Array.isArray(shots) || !shots.length || shots.length > MAX_NOVICE_SHOTS) throw new Error("请安排 1 到 16 个镜头。");
  return shots.map((shot, i) => {
    const description = shot?.description?.trim().slice(0, 1200);
    if (!description) throw new Error(`请写一句第 ${i + 1} 镜要拍什么。`);
    const useSeconds = Number(shot.useSeconds);
    if (!Number.isFinite(useSeconds) || useSeconds < 1 || useSeconds > VIDEO_MAX_SEC) throw new Error(`第 ${i + 1} 镜请填写 1 到 ${VIDEO_MAX_SEC} 秒。`);
    return {
      id: id(), beat: shot.beat.trim().slice(0, 60) || (i === 0 ? "开头" : `第 ${i + 1} 镜`),
      description, caption: shot.caption.trim().slice(0, 200), useSeconds,
      genSeconds: Math.max(VIDEO_MIN_SEC, Math.ceil(useSeconds)), trimStart: 0, camera: "全景，固定机位",
      productNote: "展示完整产品", compositeNote: "", framePrompt: "", motionPrompt: "",
      stage: "draft", layout: null, compFile: null, frameJobId: null, videoJobId: null, checkNote: "",
    };
  });
}
