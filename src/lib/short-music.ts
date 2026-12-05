// AI 配乐（ElevenLabs Eleven Music）：算长度、价格和要求，前后端都能用；真正调接口在 elevenlabs.ts
import { hookParts, hooksOf, shotLen, type ShortVideo } from "@/lib/shorts";

export const MUSIC_MODEL = "music_v2_5";
/** ElevenLabs 官方 API 价：每分钟 $0.15 */
export const MUSIC_USD_PER_MIN = 0.15;

/** 成片大概多长：正文 + 导出的开头里最长的那个 */
export function filmSeconds(v: Pick<ShortVideo, "shots" | "exportHooks">): number {
  const hooks = hooksOf(v as ShortVideo);
  const picked = v.exportHooks?.length ? hooks.filter((h) => v.exportHooks!.includes(h.id)) : hooks.slice(0, 1);
  const body = v.shots.filter((s) => !s.hook).reduce((a, s) => a + shotLen(s), 0);
  const hook = Math.max(0, ...picked.map((h) => hookParts(v as ShortVideo, h).reduce((a, p) => a + (p?.useSeconds ?? 0), 0)));
  return body + hook;
}

/** 配乐做得比成片多 1 秒，导出时剪齐再淡出；接口要求 3–600 秒 */
export const musicSeconds = (v: Pick<ShortVideo, "shots" | "exportHooks">) => Math.min(600, Math.max(3, Math.ceil(filmSeconds(v)) + 1));

export const musicUsd = (seconds: number) => Math.ceil((seconds / 60) * MUSIC_USD_PER_MIN * 100) / 100;

export const musicPrompt = () =>
  "Instrumental background music for a casual, unedited family phone video filmed at home by a parent. " +
  "Warm, light and playful: soft acoustic guitar, ukulele, light hand percussion and a little glockenspiel. " +
  "Relaxed medium tempo, simple happy melody, low-key and natural, like a track a parent adds to a family clip on TikTok. " +
  "Not cinematic, no epic build-up, no commercial jingle, no vocals.";

/** 导出时混音：配乐剪成成片长度，压低音量，开头淡入、结尾淡出，和视频原声叠在一起 */
export function musicMix(total: number, voiced: boolean): string {
  const t = Math.max(0.5, total);
  const out = Math.max(0, t - 1.2);
  const gain = voiced ? 0.3 : 0.6;
  return `[1:a]atrim=0:${t.toFixed(2)},asetpts=PTS-STARTPTS,volume=${gain},afade=t=in:d=0.4,afade=t=out:st=${out.toFixed(2)}:d=${(t - out).toFixed(2)}[m];[0:a][m]amix=inputs=2:duration=first:normalize=0[a]`;
}
