// Higgsfield 适配器（TASK-011）：画面生成平台。仅服务端调用；凭证只保存在本机 SQLite，不记录日志。
import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";

export const HF_BASE = "https://api.higgsfield.ai";

export class HiggsfieldError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export interface HfCreds {
  keyId: string;
  secret: string;
}

export function getHfCreds(): HfCreds {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = 'higgsfield'").get() as { value: string } | undefined;
  try {
    const o = row ? (JSON.parse(row.value) as Record<string, unknown>) : {};
    return { keyId: typeof o.keyId === "string" ? o.keyId : "", secret: typeof o.secret === "string" ? o.secret : "" };
  } catch {
    return { keyId: "", secret: "" };
  }
}

export function saveHfCreds(c: HfCreds) {
  getDb()
    .prepare("INSERT INTO settings (key, value) VALUES ('higgsfield', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(JSON.stringify(c));
}

export function hfPublicInfo(): { configured: boolean; keyHint: string } {
  const c = getHfCreds();
  return { configured: !!(c.keyId && c.secret), keyHint: c.keyId ? `••••${c.keyId.slice(-4)}` : "" };
}

const STATUS_MESSAGES: Record<number, string> = {
  400: "请求格式错误",
  401: "Key ID 或 Secret 无效",
  402: "Higgsfield 余额不足，请充值",
  403: "账号没有权限",
  404: "该模型对你的账号不可用，或端点不存在",
  422: "参数不符合该模型要求",
  423: "该模型暂时锁定，不可用",
  429: "请求过于频繁，请稍后再试",
  500: "Higgsfield 服务器错误",
  503: "该模型暂不可用",
};

async function hf(pathname: string, opts: { method?: string; body?: unknown; idempotencyKey?: string; timeoutMs?: number; creds?: HfCreds } = {}): Promise<unknown> {
  const c = opts.creds ?? getHfCreds();
  if (!c.keyId || !c.secret) throw new HiggsfieldError("尚未配置 Higgsfield Key，请到左边「设置」填写");
  // 网络抖动自动再试 3 次：查进度、估价、要上传地址都不扣费；提交带幂等键，重发不会重复扣费
  let res: Response | null = null;
  for (let i = 0; !res; i++) {
    try {
      res = await fetch(`${HF_BASE}${pathname}`, {
        method: opts.method ?? "GET",
        headers: {
          Authorization: `Key ${c.keyId}:${c.secret}`,
          ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...(opts.idempotencyKey ? { "Idempotency-Key": opts.idempotencyKey } : {}),
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 60_000),
      });
    } catch (e) {
      const cause = e instanceof Error ? ((e.cause as { code?: string } | undefined)?.code ?? e.name) : "";
      console.warn(`[higgsfield] ${opts.method ?? "GET"} ${pathname.split("/").slice(0, 2).join("/")} 第 ${i + 1} 次网络错误：${cause}`);
      if (i >= 3 || (!opts.idempotencyKey && opts.method === "POST" && pathname !== "/files/generate-upload-url" && !pathname.startsWith("/estimate/")))
        throw new HiggsfieldError("网络错误，无法连接 Higgsfield");
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const d = data as { detail?: unknown; message?: unknown } | null;
    const detail = typeof d?.detail === "string" ? d.detail : typeof d?.message === "string" ? d.message : "";
    throw new HiggsfieldError(`${STATUS_MESSAGES[res.status] ?? `Higgsfield 返回错误（HTTP ${res.status}）`}${detail ? `：${detail.length > 300 ? `${detail.slice(0, 60)}…${detail.slice(-240)}` : detail}` : ""}`, res.status);
  }
  return data;
}

export type HfStatus = "queued" | "in_progress" | "completed" | "failed" | "nsfw" | "canceled";

export interface HfRequest {
  request_id: string;
  status: HfStatus;
  images?: { url: string }[];
  video?: { url: string };
  expires_at?: string;
  error?: string;
}

/** 估价：部分模型返回具体金额（usd），按 token 计费的模型只返回计价说明（description） */
export async function estimate(
  endpoint: string, input: Record<string, unknown>, creds?: HfCreds, onMissingUsd?: (shape: string) => void,
): Promise<{ usd: number; description: string }> {
  const raw = await hf(`/estimate/${endpoint}`, { method: "POST", body: input, creds });
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : undefined;
  const value = r?.usd;
  const usd = typeof value === "number" || (typeof value === "string" && value.trim()) ? Number(value) : NaN;
  if (onMissingUsd && (!Number.isFinite(usd) || usd <= 0)) {
    const kind = (v: unknown) => v === null ? "null" : Array.isArray(v) ? "array" : typeof v;
    const known = ["usd", "pricing_description", "credits", "price", "cost", "currency", "data", "estimate", "detail", "error", "message"];
    const fields = r ? known.filter((name) => Object.hasOwn(r, name)) : [];
    onMissingUsd(JSON.stringify({
      type: kind(raw),
      ...(r && { fields: Object.fromEntries(fields.map((name) => [name, kind(r[name])])),
        otherFields: Object.keys(r).length - fields.length }),
    }));
  }
  return { usd, description: typeof r?.pricing_description === "string" ? r.pricing_description : "" };
}

/** idempotencyKey：同一个键重复提交不会重复扣费（断线重连时用原来的键） */
export function submit(endpoint: string, input: Record<string, unknown>, idempotencyKey: string = randomUUID(), creds?: HfCreds): Promise<HfRequest> {
  return hf(`/${endpoint}`, { method: "POST", body: input, idempotencyKey, creds }) as Promise<HfRequest>;
}

export function getStatus(requestId: string, creds?: HfCreds): Promise<HfRequest> {
  return hf(`/requests/${encodeURIComponent(requestId)}/status`, { creds }) as Promise<HfRequest>;
}

export async function deleteRequest(requestId: string, creds?: HfCreds): Promise<void> {
  await hf(`/requests/${encodeURIComponent(requestId)}`, { method: "DELETE", creds });
}

export async function waitFor(requestId: string, timeoutMs = 15 * 60_000): Promise<HfRequest> {
  const end = Date.now() + timeoutMs;
  let delay = 3000;
  while (Date.now() < end) {
    const r = await getStatus(requestId);
    if (r.status === "completed") return r;
    if (r.status === "failed") throw new HiggsfieldError(`生成失败（不收费）${r.error ? `：${r.error}` : ""}，请重试`);
    if (r.status === "nsfw") throw new HiggsfieldError("内容被审核拦截（不收费），请调整画面描述");
    if (r.status === "canceled") throw new HiggsfieldError("任务已取消");
    await new Promise((res) => setTimeout(res, delay));
    delay = Math.min(15_000, Math.round(delay * 1.5));
  }
  throw new HiggsfieldError("等待生成结果超时，可稍后在任务列表中查看");
}

/** 上传本机文件，返回模型可用的公网 URL（需用户已同意上传） */
export async function uploadFile(bytes: Buffer, contentType: string, creds?: HfCreds): Promise<string> {
  const u = (await hf("/files/generate-upload-url", { method: "POST", body: { content_type: contentType }, creds })) as {
    public_url: string;
    upload_url: string;
    upload_headers?: Record<string, string>;
  };
  // 上传不扣费：网络抖动（fetch failed）或 5xx 自动重试 3 次
  let put: Response | null = null;
  for (let i = 0; i < 3; i++) {
    try {
      put = await fetch(u.upload_url, { method: "PUT", headers: u.upload_headers ?? { "Content-Type": contentType }, body: new Uint8Array(bytes), signal: AbortSignal.timeout(60_000) });
      if (put.ok || put.status < 500) break;
    } catch {
      put = null;
    }
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
  if (!put) throw new HiggsfieldError("素材上传失败：网络连不上 Higgsfield 存储，重试 3 次都失败（没扣费）");
  if (!put.ok) throw new HiggsfieldError(`素材上传失败（HTTP ${put.status}，没扣费）`);
  return u.public_url;
}
