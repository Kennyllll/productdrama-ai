// 广告人声（ElevenLabs 配音）：声音列表、价格、成片时间线和混音，前后端都能用；真正调接口在 elevenlabs.ts
import { bodyOf, hookParts, hooksOf, shotLen, type ShortVideo } from "@/lib/shorts";

export const VOICE_MODEL = "eleven_multilingual_v2";
/** ElevenLabs 官方 API 价：Multilingual v2 每 1000 个字母 $0.08 */
export const VOICE_USD_PER_1K = 0.08;
export const VOICES = [
  { id: "cgSgspJ2msm6clMCkdW9", label: "像妈妈随口说" },
  { id: "iP95p4xoKVk53GoZ742B", label: "像爸爸随口说" },
  { id: "FGY2WhTYpPnrIDTdsKH5", label: "带货博主女声" },
  { id: "TX3LPaxmHKxFdv7VOQHJ", label: "带货博主男声" },
] as const;
export const voiceLabel = (id?: string) => VOICES.find((x) => x.id === id)?.label ?? VOICES[0].label;
export const voiceUsd = (chars: number) => Math.max(0.01, Math.ceil((chars / 1000) * VOICE_USD_PER_1K * 100) / 100);

/** 成片里每段说一句：开头（含切镜第二段）算一段，正文每镜一段；秒数按加快后的 */
export function voiceSlots(v: Pick<ShortVideo, "shots" | "exportHooks">): { shotId: string; seconds: number; hook: boolean }[] {
  const hooks = hooksOf(v);
  const h = (v.exportHooks?.length ? hooks.find((x) => v.exportHooks!.includes(x.id)) : undefined) ?? hooks[0];
  const head = h ? [{ shotId: h.id, seconds: Math.round(hookParts(v, h).reduce((a, p) => a + shotLen(p), 0) * 10) / 10, hook: true }] : [];
  return [...head, ...bodyOf(v).filter((s) => !s.endCard).map((s) => ({ shotId: s.id, seconds: shotLen(s), hook: false }))];
}

/** 一句话最多几个词：广告口播每秒约 2.6 个英文词 */
export const maxWords = (seconds: number) => Math.max(4, Math.floor(seconds * 2.6));

/** 字幕里叫人留言的关键词，比如「Comment BIKE for the link」里的 BIKE */
export function ctaKeyword(captions: string[]): string | null {
  for (const c of [...captions].reverse()) {
    const m = c.match(/\bcomment\s+["“']?([A-Za-z0-9]{2,20})["”']?/i);
    if (m && !/^(below|here|and|for|the|a|if)$/i.test(m[1])) return m[1].toUpperCase();
  }
  return null;
}

/** 人声在下一句开始前说不完就稍微说快一点，最多 1.25 倍 */
export function lineTempo(seconds: number, room: number): number {
  const r = room - 0.1;
  return seconds > r && r > 0 ? Math.round(Math.min(1.25, seconds / r) * 1000) / 1000 : 1;
}

/** 导出混音：视频原声 + 配乐（可无）+ 每句人声按开始时间放；有人声时配乐和原声压低 */
export function soundMix(o: { total: number; voiced: boolean; music: boolean; lines: { start: number; tempo: number }[] }): string {
  const t = Math.max(0.5, o.total);
  const talk = o.lines.length > 0;
  const parts = [`[0:a]volume=${talk ? 0.5 : 1}[a0]`];
  const labels = ["[a0]"];
  if (o.music) {
    const out = Math.max(0, t - 1.2);
    const gain = talk ? 0.2 : o.voiced ? 0.3 : 0.6;
    parts.push(`[1:a]atrim=0:${t.toFixed(2)},asetpts=PTS-STARTPTS,volume=${gain},afade=t=in:d=0.4,afade=t=out:st=${out.toFixed(2)}:d=${(t - out).toFixed(2)}[m]`);
    labels.push("[m]");
  }
  const k = o.music ? 2 : 1;
  o.lines.forEach((l, i) => {
    const ms = Math.round(l.start * 1000);
    parts.push(`[${k + i}:a]aformat=channel_layouts=stereo,${l.tempo > 1 ? `atempo=${l.tempo},` : ""}adelay=${ms}|${ms},volume=1.3[v${i}]`);
    labels.push(`[v${i}]`);
  });
  parts.push(`${labels.join("")}amix=inputs=${labels.length}:duration=first:normalize=0[a]`);
  return parts.join(";");
}

export const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;
