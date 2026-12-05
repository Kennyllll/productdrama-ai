// ElevenLabs（对白 / 旁白 / 配乐）。仅服务端调用；Key 只保存在本机 SQLite，不记录日志。
import { getDb } from "@/lib/db";

const BASE = "https://api.elevenlabs.io/v1";

const STATUS_MESSAGES: Record<number, string> = {
  401: "ElevenLabs Key 无效",
  403: "ElevenLabs Key 没有读取账户信息的权限（创建 Key 时勾选 User: Read）",
  429: "ElevenLabs 请求过于频繁或额度用完，请稍后再试",
  500: "ElevenLabs 服务器错误，请稍后再试",
};

export function getElevenLabsKey(): string {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = 'elevenlabs'").get() as { value: string } | undefined;
  try {
    const o = row ? (JSON.parse(row.value) as Record<string, unknown>) : {};
    return typeof o.apiKey === "string" ? o.apiKey : "";
  } catch {
    return "";
  }
}

export function saveElevenLabsKey(apiKey: string) {
  getDb()
    .prepare("INSERT INTO settings (key, value) VALUES ('elevenlabs', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(JSON.stringify({ apiKey }));
}

export function elevenLabsPublicInfo(): { configured: boolean; keyHint: string } {
  const k = getElevenLabsKey();
  return { configured: k !== "", keyHint: k ? `••••${k.slice(-4)}` : "" };
}

/** 读取模型列表测试 Key（不需要 user_read 权限），再尽量读额度；都不产生费用 */
export async function testElevenLabs(): Promise<{ used: number; limit: number; tier: string } | null> {
  const key = getElevenLabsKey();
  if (!key) throw new Error("尚未配置 ElevenLabs Key");
  const get = (path: string) => fetch(`${BASE}/${path}`, { headers: { "xi-api-key": key }, signal: AbortSignal.timeout(20_000) });
  const res = await get("models");
  if (!res.ok) throw new Error(res.status === 401 ? "ElevenLabs Key 无效" : (STATUS_MESSAGES[res.status] ?? `ElevenLabs 返回 ${res.status}`));
  const sub = await get("user/subscription");
  if (!sub.ok) return null;
  const s = (await sub.json()) as { character_count?: number; character_limit?: number; tier?: string };
  return { used: s.character_count ?? 0, limit: s.character_limit ?? 0, tier: s.tier ?? "" };
}

const MUSIC_ERRORS: Record<number, string> = {
  401: "ElevenLabs Key 无效，或这个 Key 没开「Music」权限：到 ElevenLabs 后台给 Key 勾上 Music",
  402: "ElevenLabs 额度不够或套餐不含配乐：配乐要 Starter 以上的付费套餐",
  403: "ElevenLabs 不让这个账号用配乐：配乐要 Starter 以上的付费套餐，Key 要开「Music」权限",
  429: "ElevenLabs 请求太频繁或额度用完，请稍后再试",
};

/** 生成一首纯音乐（Eleven Music），返回 mp3；按秒数收费，失败不返回文件 */
export async function composeMusic(prompt: string, seconds: number, model: string): Promise<Buffer> {
  const key = getElevenLabsKey();
  if (!key) throw new Error("还没配 ElevenLabs Key：先到「设置」里填");
  const res = await fetch(`${BASE}/music`, {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, music_length_ms: Math.round(seconds * 1000), model_id: model, force_instrumental: true }),
    signal: AbortSignal.timeout(300_000),
  });
  if (!res.ok) {
    let why = "";
    try {
      const j = (await res.json()) as { detail?: string | { message?: string } };
      why = typeof j.detail === "string" ? j.detail : (j.detail?.message ?? "");
    } catch {}
    throw new Error(`${MUSIC_ERRORS[res.status] ?? `ElevenLabs 返回 ${res.status}`}${why ? `（${why.slice(0, 200)}）` : ""}。这次没做出配乐`);
  }
  return Buffer.from(await res.arrayBuffer());
}

const VOICE_ERRORS: Record<number, string> = {
  401: "ElevenLabs Key 无效，或这个 Key 没开「Text to Speech」权限：到 ElevenLabs 后台给 Key 勾上",
  402: "ElevenLabs 额度不够：到 ElevenLabs 后台加额度",
  403: "ElevenLabs 不让这个账号用这个声音：要付费套餐",
  429: "ElevenLabs 请求太频繁或额度用完，请稍后再试",
};

/** 一句话配音（Text to Speech），返回 mp3；按字母数收费，失败不返回文件 */
export async function speak(text: string, voiceId: string, model: string): Promise<Buffer> {
  const key = getElevenLabsKey();
  if (!key) throw new Error("还没配 ElevenLabs Key：先到「设置」里填");
  const res = await fetch(`${BASE}/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ text, model_id: model, voice_settings: { stability: 0.4, similarity_boost: 0.75, style: 0.3, use_speaker_boost: true } }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    let why = "";
    try {
      const j = (await res.json()) as { detail?: string | { message?: string } };
      why = typeof j.detail === "string" ? j.detail : (j.detail?.message ?? "");
    } catch {}
    throw new Error(`${VOICE_ERRORS[res.status] ?? `ElevenLabs 返回 ${res.status}`}${why ? `（${why.slice(0, 200)}）` : ""}。这句没配出来`);
  }
  return Buffer.from(await res.arrayBuffer());
}
