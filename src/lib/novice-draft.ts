import { findTemplate, VIDEO_MAX_SEC, VIDEO_MIN_SEC, type ShortShot } from "@/lib/shorts";
import { hasChineseSpeech, hasHan, SPEECH_BLOCK } from "@/lib/short-speech";
import { MOVES } from "@/lib/shorts-set";

export type NoviceShot = { beat: string; description: string; useSeconds: number; caption: string; camera?: string; line?: string };
export const MAX_NOVICE_SHOTS = 16;
export const noviceBeat = (beat: string) => beat.replace(/小冲突|痛点|情绪回报|钩子|CTA|Logo/g, (old) => ({
  小冲突: "遇到难题", 痛点: "遇到难题", 情绪回报: "人物反应", 钩子: "开场画面", CTA: "引导字幕", Logo: "品牌标志",
})[old] ?? old);

export const NOVICE_SHOT_SIZES = ["特写", "近景", "中景", "全景"] as const;
export const NOVICE_ANGLES = ["自动", "斜正面", "侧后方", "低机位", "俯拍"] as const;
const sizes = [/特写|close[ -]?up|macro/i, /近景|tight shot/i, /中景|medium/i, /全景|远景|wide|establish/i];
const angles = [/正面|迎面|front/i, /后方|背后|背面|侧后|车后|behind|from the back|rear/i,
  /低机位|低角度|地面|low angle|floor|蹲拍|蹲着拍/i, /俯|top|high angle|overhead/i];
const legacyMoves = [
  ["push", /推进|推镜|镜头推|push[- ]?in|dolly[- ]?in/i],
  ["pull", /拉镜|镜头拉|pull[- ]?(?:back|out)|dolly[- ]?out/i],
  ["orbitL", /左(?:环绕|绕)|orbit left|left orbit/i],
  ["orbitR", /环绕|orbit/i],
  ["static", /三脚架|tripod|locked[- ]?off|\bstatic\b/i],
] as const;

export function noviceCameraOf(camera = "") {
  return {
    size: NOVICE_SHOT_SIZES[sizes.findIndex((pattern) => pattern.test(camera))] ?? "中景",
    angle: NOVICE_ANGLES[angles.findIndex((pattern) => pattern.test(camera)) + 1],
    move: MOVES.find(({ label }) => camera.includes(label))?.id ??
      legacyMoves.find(([, pattern]) => pattern.test(camera))?.[0] ?? "handheld",
  };
}

export function noviceCameraText({ size, angle, move }: ReturnType<typeof noviceCameraOf>) {
  return [size, MOVES.find(({ id }) => id === move)?.label, angle === "自动" ? "" : angle].filter(Boolean).join("，");
}

export function noviceStory({ style, product, place, occasion, brief, actor, rides, alternate }: {
  style: string; product: string; place?: string; occasion?: string; brief: string;
  actor?: string; rides: boolean; alternate: boolean;
}): NoviceShot[] {
  const template = findTemplate(style);
  const setting = [place, occasion].filter(Boolean).join(" · ");
  const open = actor ? `${actor} ${rides ? "扶住车把，低头看车" : "低头看向身边的产品"}，露出好奇的表情` : `先拍清 ${product} 的完整外形`;
  const tryIt = actor ? rides ? `${actor} 骑上车，双手握住车把，向前短骑一段` : `${actor} 蹲在产品旁，指向想让观众看到的细节` : "产品保持不动，换一个角度展示外形";
  const reaction = actor ? `${actor} ${rides ? "扶住车把，抬头笑了" : "在产品旁抬头笑了，再看回产品"}` : "产品保持原位，最后留出字幕空间";
  const lead = actor ? `${actor} ${rides ? "扶着车把，认真看车" : "看了看产品，停顿一下再靠近"}` : "换到侧面，让观众看清产品的轮廓";
  const scenes = template.id === "pov-gift"
    ? [open, tryIt, reaction]
    : template.id === "unboxing"
      ? [actor ? `${actor} 在产品旁指向真实包装` : "展示产品及真实包装", lead, tryIt, reaction]
      : [open, lead, tryIt, reaction, actor && !rides ? `${actor} 在产品旁指向产品，保留完整外形作为收尾` : reaction];
  const cameras = alternate
    ? ["中景，环绕", "中景，拉远", "中景，固定机位", "中景，推近", "中景，固定机位"]
    : ["中景，推近", "中景，固定机位", "中景，环绕", "中景，拉远", "中景，固定机位"];
  return template.beats.map((beat, i) => ({
    beat: noviceBeat(beat.label),
    description: `${scenes[i]}。${i === 0 && setting ? ` 场地：${setting}。` : ""}${i === (template.id === "pov-gift" ? 1 : 2) && brief.trim() ? ` 拍摄重点：${brief.trim().slice(0, 300)}` : ""}`,
    camera: actor && rides && scenes[i] === tryIt ? `${cameras[i]}，斜正面` : cameras[i],
    line: !actor ? "" : i === 0 ? alternate ? "Look what we found!" : "Want to see this?" : i === scenes.length - 1 ? alternate ? "That was fun!" : "Let's do that again!" : "",
    caption: "",
    useSeconds: beat.seconds,
  }));
}

export function draftNoviceShots(shots: NoviceShot[], id: () => string): ShortShot[] {
  if (!Array.isArray(shots) || !shots.length || shots.length > MAX_NOVICE_SHOTS) throw new Error("请安排 1 到 16 个镜头。");
  return shots.map((shot, i) => {
    const description = shot?.description?.trim().slice(0, 1200);
    if (!description) throw new Error(`请写一句第 ${i + 1} 镜要拍什么。`);
    const line = shot.line?.trim().slice(0, 200);
    if (line && (hasHan(line) || hasChineseSpeech(line))) throw new Error(`第 ${i + 1} 镜：${SPEECH_BLOCK}`);
    const useSeconds = Number(shot.useSeconds);
    if (!Number.isFinite(useSeconds) || useSeconds < 1 || useSeconds > VIDEO_MAX_SEC) throw new Error(`第 ${i + 1} 镜请填写 1 到 ${VIDEO_MAX_SEC} 秒。`);
    return {
      id: id(), beat: noviceBeat(shot.beat.trim()).slice(0, 60) || (i === 0 ? "开头" : `第 ${i + 1} 镜`),
      description, caption: shot.caption.trim().slice(0, 200), useSeconds,
      genSeconds: Math.max(VIDEO_MIN_SEC, Math.ceil(useSeconds)), trimStart: 0, camera: noviceCameraText(noviceCameraOf(shot.camera)),
      productNote: "展示完整产品", compositeNote: "", framePrompt: "", motionPrompt: line ? `The camera operator says from behind the camera: “${line.replace(/[“”"\n\r]/g, " ")}”` : "",
      stage: "draft", layout: null, compFile: null, frameJobId: null, videoJobId: null, checkNote: "",
    };
  });
}
