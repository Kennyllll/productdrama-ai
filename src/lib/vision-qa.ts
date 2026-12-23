// 视觉质检（先用 Gemini，Gemini 没 Key 或出错就用大脑的 Kimi K3 看图）：看最终关键帧，按清单找结构 / 物理错误。仅服务端调用；Key 只保存在本机 SQLite，不记录日志。
import { AsyncLocalStorage } from "node:async_hooks";
import sharp from "sharp";
import { getDb } from "@/lib/db";
import type { KimiPart } from "@/lib/brain/kimi";
import type { ClauseVerdict } from "@/lib/bible-photo-check";
import { FILMER_HAND_MAX_PERCENT, isOversizedFilmerHand } from "@/lib/shorts-operator";

/** 按顺序尝试：Google 下线旧模型时返回 404，繁忙时 503，换下一个 */
export const VISION_MODELS = ["gemini-3.5-flash", "gemini-3.8-flash"];
const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

const STATUS_MESSAGES: Record<number, string> = {
  400: "请求格式错误或 Key 无效",
  401: "Gemini Key 无效",
  402: "Gemini 账户没钱了（要去 Google AI Studio 充值或开通付费）",
  403: "Gemini Key 无权限，请检查是否开通 Generative Language API",
  429: "Gemini 请求过于频繁或额度用完，请稍后再试",
  500: "Gemini 服务器错误，请稍后再试",
  503: "Gemini 服务繁忙，请稍后再试",
};

export function getVisionKey(): string {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = 'vision'").get() as { value: string } | undefined;
  try {
    const o = row ? (JSON.parse(row.value) as Record<string, unknown>) : {};
    return typeof o.apiKey === "string" ? o.apiKey : "";
  } catch {
    return "";
  }
}

export function saveVisionKey(apiKey: string) {
  getDb()
    .prepare("INSERT INTO settings (key, value) VALUES ('vision', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(JSON.stringify({ provider: "gemini", apiKey }));
}

export function visionPublicInfo(): { configured: boolean; keyHint: string } {
  const k = getVisionKey();
  return { configured: k !== "", keyHint: k ? `••••${k.slice(-4)}` : "" };
}

type Part = { text: string } | { inline_data: { mime_type: string; data: string } };

// kimi.ts 带 server-only，单元测试里不能直接 import：Key 在这里读，调用时再动态加载
function getBrainKey(): string {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = 'brain'").get() as { value: string } | undefined;
  try {
    const o = row ? (JSON.parse(row.value) as Record<string, unknown>) : {};
    return typeof o.apiKey === "string" ? o.apiKey : "";
  } catch {
    return "";
  }
}

/** Gemini 或大脑 Kimi 有一个能用，就能自动检查 */
/** 真实感对照图（gen_jobs 的 id），存在 settings.realism_ref */
export function realismRefJob(): string | null {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = 'realism_ref'").get() as { value: string } | undefined;
  return row?.value.trim() || null;
}

export function visionReady(): boolean {
  return !!getVisionKey() || !!getBrainKey();
}

export const FILMER_HAND_FRAME_CHECK =
  'Inspect the filming person’s hand separately from the rider’s hands. A permitted hand is not an extra person. Report if it overlaps any visible part of the product (even just a wheel or grip) or another person, even if the hand is scripted. For a non-selfie, also report if it shows a long forearm or sleeve, looks sharp or CGI-clean, has unnaturally bent fingers, floats, or does not enter from the frame edge. For a scripted point, only the index finger is extended; an open palm is wrong. Start each issue with "拍摄者的手：". Count the thumb and fingers: more than 5 digits is always an issue; fewer than 5 is an issue only when no digit is cut off by the frame edge or hidden behind the hand or an object. Report it exactly as "拍摄者的手：手指数量不对（数到 N 根）", using the counted number.';
export const FILMER_HAND_VIDEO_CHECK =
  'The allowed hand of the person filming is never an extra person. In every supplied frame count its thumb and fingers: more than 5 digits is always an issue; fewer than 5, or a count that changes between frames, is an issue only when it is not explained by a digit cut off by the frame edge or hidden behind the hand or an object. Report "拍摄者的手：第 X 秒手指数量不对（N 根）", replacing X with the timestamp and N with the counted number. Also report if the hand looks stiff or robotic, frozen in place, jerks or morphs, or if it grows or moves toward the lens; start each issue with "拍摄者的手：" and include the time.';

const HAND_WIDTH_CHECK = `Measure the full visible filming hand (not the rider's hand) from its leftmost to rightmost pixel, as a percentage of the entire frame width. More than ${FILMER_HAND_MAX_PERCENT}% is a failure even for a scripted gesture. Report it as "拍摄者的手：手太大" (with the timestamp for video) and include the numeric percentage in filmerHandWidthPct. Use null if no filming hand is visible.`;

export function filmerHandWidthIssue(width: unknown, t?: number): string | null {
  if (typeof width !== "number" || !Number.isFinite(width) || width <= FILMER_HAND_MAX_PERCENT + 1e-9 || width > 100) return null;
  return `拍摄者的手：${t === undefined ? "" : sec(t)}手太大（约占画面宽度 ${Math.ceil(width)}%，上限 ${FILMER_HAND_MAX_PERCENT}%）`;
}

function withHandWidth(issues: string[], width: unknown, t?: number): string[] {
  const issue = filmerHandWidthIssue(width, t);
  return issue ? [...issues.filter(x => !isOversizedFilmerHand(x)), issue] : issues;
}

// K3 看图按 token 收费：包在 withVisionSpend 里的检查，花了多少记下来写进账本（Gemini 不回报价格，不记）
const spend = new AsyncLocalStorage<{ usd: number }>();
export async function withVisionSpend<T>(fn: () => Promise<T>): Promise<{ value: T; usd: number }> {
  const box = { usd: 0 };
  const value = await spend.run(box, fn);
  return { value, usd: box.usd };
}

// Gemini 欠费 / Key 失效时每次都会失败：失败后 10 分钟内直接用 K3，不白等
let geminiDownUntil = 0;

async function generate(parts: Part[], timeoutMs: number): Promise<unknown> {
  let gErr = "";
  if (getVisionKey() && Date.now() >= geminiDownUntil) {
    try {
      return await geminiGenerate(parts, timeoutMs);
    } catch (e) {
      gErr = e instanceof Error ? e.message : "Gemini 请求失败";
      geminiDownUntil = Date.now() + 10 * 60_000;
    }
  }
  if (!getBrainKey()) throw new Error(gErr || "尚未配置视觉质检 Key");
  try {
    return await kimiGenerate(parts, timeoutMs);
  } catch (e) {
    throw new Error(`${gErr ? `${gErr}；` : ""}Kimi K3 也没看成：${e instanceof Error ? e.message : "未知错误"}`);
  }
}

async function kimiGenerate(parts: Part[], timeoutMs: number): Promise<unknown> {
  const { kimiChat, parseJson } = await import("@/lib/brain/kimi");
  const content: KimiPart[] = parts.map((p) =>
    "text" in p ? { type: "text", text: p.text } : { type: "image_url", image_url: { url: `data:${p.inline_data.mime_type};base64,${p.inline_data.data}` } },
  );
  const { message, usage } = await kimiChat({ messages: [{ role: "user", content }], effort: "low", json: true, timeoutMs: timeoutMs * 2 });
  const box = spend.getStore();
  if (box) box.usd += usage.usd;
  return parseJson(message.content);
}

async function geminiGenerate(parts: Part[], timeoutMs: number): Promise<unknown> {
  const key = getVisionKey();
  let res: Response | null = null;
  let lastErr = "";
  let quota = false;
  // Gemini 高峰期经常 503：每轮把模型都试一遍，最多 3 轮，轮间等待
  outer: for (let round = 0; round < 3; round++) {
    if (round) await new Promise((r) => setTimeout(r, round * 8_000));
    for (const model of VISION_MODELS) {
      try {
        res = await fetch(`${BASE}/${model}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { responseMimeType: "application/json", temperature: 0 } }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (e) {
        const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
        lastErr = timedOut ? "Gemini 响应超时" : "网络错误，无法连接 Gemini";
        res = null;
        if (timedOut) continue;
        break;
      }
      if (res.ok) break;
      lastErr = STATUS_MESSAGES[res.status] ?? `Gemini 返回错误（HTTP ${res.status}）`;
      // 免费层每个模型每天只有少量请求；按模型分开计数，换下一个模型试
      if (res.status === 429 && /PerDay|FreeTier/i.test(await res.clone().text().catch(() => ""))) quota = true;
      if (res.status !== 404 && res.status !== 503 && res.status !== 429) break;
    }
    if (res?.ok || (res && res.status !== 503) || quota) break outer;
  }
  if (!res?.ok && quota) throw new Error("Gemini 免费额度今天已用完（每个模型每天约 20 次），请在 Google AI Studio 给该项目开通付费，或明天再试");
  if (!res?.ok) throw new Error(res?.status === 404 ? "Gemini 模型已下线，请更新 VISION_MODELS" : lastErr || "Gemini 请求失败");
  const body = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] } | null;
  const text = body?.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? "").join("").trim();
  if (!text) throw new Error("Gemini 没有返回内容");
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("Gemini 返回的不是有效 JSON");
  }
}

export async function testVision(): Promise<void> {
  await generate([{ text: 'Reply with this JSON only: {"ok": true}' }], 45_000);
}

const jpegPart = async (img: Buffer, max: number): Promise<Part> => ({
  inline_data: { mime_type: "image/jpeg", data: (await sharp(img).resize(max, max, { fit: "inside" }).jpeg({ quality: 88 }).toBuffer()).toString("base64") },
});

export interface VisionReview {
  pass: boolean;
  issues: string[];
  /** 其中产品形状 / 零件和实物不一致的问题 */
  product?: string[];
}

/** 产品资料逐句对照实物照：先认出每张照片车头朝哪边，再逐句写看到了什么、才判对错；看 2 遍，任何一遍判错就算错 */
export async function checkBibleClauses(o: { productName: string; items: { id: string; label: string; text: string }[]; photos: { label: string; img: Buffer }[] }): Promise<Record<string, ClauseVerdict>> {
  const name = o.productName || "product";
  const prompt = [
    `You verify a spec sheet of the ${name} against real photos of it. The statements are in Chinese. Be strict: the spec sheet may contain mistakes, and your job is to find them.`,
    "Step 1. For every photo, write which side of the image the product's FRONT is on (front = front wheel, handlebar, front basket; back = seat, rear wheels, rear basket).",
    "Step 2. For each numbered statement, first write \"seen\": what the photos actually show for it, in plain words, before deciding. For any bend or curve, use the side photo and say where the TOP end of that part is compared with its BOTTOM end: further toward the front, further toward the back, or straight above. For a position, say which part it is on.",
    'Then decide: "match" only if what you saw agrees with the statement in every detail (direction of every bend, which part, color, count); "wrong" if any detail differs (e.g. the statement says a part bends toward the seat but its top end is further toward the front); "unseen" if no photo shows it clearly.',
    'For "wrong": why = one short Simplified Chinese sentence saying what the photos show; fix = the statement rewritten in Simplified Chinese so it matches the photos, same style and about the same length. Otherwise why and fix are "".',
    "Statements:",
    ...o.items.map((x) => `${x.id}. [${x.label}] ${x.text}`),
    'Return JSON only: {"photos": [{"label": string, "front": string}], "items": [{"id": string, "seen": string, "verdict": "match" | "wrong" | "unseen", "why": string, "fix": string}]}',
  ].join("\n");
  const side = (l: string) => /side|侧/i.test(l);
  const photos = [...o.photos.filter((p) => side(p.label)), ...o.photos.filter((p) => !side(p.label))];
  const parts: Part[] = [{ text: prompt }];
  for (const p of photos) parts.push({ text: `Real photo (${p.label}):` }, await jpegPart(p.img, side(p.label) ? 1536 : 1024));
  const runs = (await Promise.all([0, 1].map(() => generate(parts, 120_000)))) as { items?: unknown }[];
  const out: Record<string, ClauseVerdict> = {};
  for (const data of runs)
    for (const r of Array.isArray(data?.items) ? data.items : []) {
      if (!r || typeof r !== "object") continue;
      const x = r as Record<string, unknown>;
      const id = String(x.id);
      const v: ClauseVerdict = {
        verdict: x.verdict === "match" || x.verdict === "wrong" ? x.verdict : "unseen",
        why: typeof x.why === "string" ? x.why : "",
        fix: typeof x.fix === "string" ? x.fix : "",
      };
      if (!out[id] || v.verdict === "wrong" || (out[id].verdict === "unseen" && v.verdict === "match")) if (out[id]?.verdict !== "wrong") out[id] = v;
    }
  return out;
}

/** 照片 / AI 建的模型：按每张实物照的角度截一张模型图，逐零件找形状不一样的地方 */
export async function compareModelToPhotos(o: { productName: string; structure: string; pairs: { label: string; render: Buffer; photo: Buffer }[] }): Promise<{ label: string; issues: string[] }[]> {
  const name = o.productName || "product";
  const prompt = [
    `Each pair below shows a 3D model render of the ${name} (gray or plain) and then a real photo of the same product from about the same angle.`,
    o.structure ? `The real product is: ${o.structure}` : "",
    "For every pair, compare the SHAPE part by part and list every part of the 3D model that differs from the real photo: missing, extra, merged, bent differently, wrong size or proportion, wrong position, a hole or cut-out that is missing or filled. Check the handlebar and its stem, the seat and backrest (holes), baskets, fenders, pedals and cranks, every frame tube and how it bends, every wheel and its size.",
    "Ignore colors, materials, textures, logos, stickers, background, lighting and small differences of camera angle.",
    'Return JSON only: {"pairs": [{"pair": number, "issues": string[]}]}. Each issue is ONE short sentence in Simplified Chinese naming the part (e.g. "车把立管是直的，实物向后弯"). Empty issues if the shape matches.',
  ].filter(Boolean).join("\n");
  const parts: Part[] = [{ text: prompt }];
  for (const [i, p] of o.pairs.entries()) parts.push({ text: `Pair ${i + 1} (${p.label}): 3D model render, then real photo.` }, await jpegPart(p.render, 1024), await jpegPart(p.photo, 1024));
  const data = (await generate(parts, 150_000)) as { pairs?: unknown };
  const got = Array.isArray(data.pairs) ? (data.pairs as { pair?: unknown; issues?: unknown }[]) : [];
  return o.pairs.map((p, i) => {
    const r = got.find((x) => x.pair === i + 1);
    const issues = Array.isArray(r?.issues) ? r.issues.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()).slice(0, 8) : [];
    return { label: p.label, issues };
  });
}

export interface SupportSpot {
  support: string;
  /** 空场景里不该有的人 / 车（AI 没听话画进去了） */
  intruders: string[];
  /** 车应占的框（0–1，相对画面）：轮子落在支撑物前的地面上，车顶碰到支撑物 */
  box: { x0: number; y0: number; x1: number; y1: number };
  /** 车顶在画面里应朝哪边倾才能靠到支撑物：away = 支撑物在车后面、正对镜头 */
  lean: "left" | "right" | "away";
}

/** 单独逐辆检查车辆：嵌进墙 / 门框、被墙体切断、结构变形。混在大清单里时 Gemini 常漏看 */
export async function vehicleProblems(plate: Buffer): Promise<string[]> {
  const prompt = [
    "Look only at the vehicles in this film still (motorcycles, cars, bicycles, scooters). Check each one as a strict film continuity supervisor.",
    "1. Is any part of it hidden or cut off? A part may only be hidden by an object that is clearly IN FRONT of it (closer to the camera) and that is physically separate from it. If the vehicle's body or a wheel disappears into a wall, door jamb, garage door frame, pillar, side wall or the floor — so that in 3D the vehicle would have to overlap that solid surface — it is embedded, which is an error. A vehicle standing right at an opening edge with its rear vanishing behind the jamb is embedded unless there is visible room behind the jamb.",
    "2. Count its wheels and check they sit on the floor on real axles; check for melted, missing or duplicated parts.",
    'Return JSON only: {"vehicles": [{"name": string, "hidden_by": string | null, "embedded": boolean, "wheels": number, "deformed": boolean}], "problems": string[]} with problems short Simplified Chinese phrases for every embedded or deformed vehicle (e.g. "摩托车一半嵌在墙里", "摩托车有三个轮子"), [] if none.',
  ].join("\n");
  const data = (await generate([{ text: prompt }, await jpegPart(plate, 1536)], 90_000)) as { problems?: unknown };
  return Array.isArray(data.problems) ? data.problems.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [];
}

/** T 形车把：只在图里标出两个握把和立管接横杆的点（0–1 坐标），偏没偏由平台按 3D 算 */
export async function locateHandlebar(image: Buffer, productName: string, hands = false): Promise<{ a: [number, number]; b: [number, number]; joint: [number, number]; inner?: [number, number][]; fists?: ([number, number] | null)[] } | null> {
  const prompt = [
    `Find the T-shaped handlebar of the ${productName || "product"} in this image: a crossbar with a grip at each end, and a stem that comes up from below and joins the crossbar.`,
    "Give image coordinates [x, y], each from 0 to 1000 (x from the left edge, y from the top edge):",
    "- grip_left / grip_right: the middle of each grip as seen in the image (where a hand holds it, even if a hand covers it);",
    "- joint: the exact point where the stem meets the crossbar.",
    ...(hands
      ? [
          "- inner_left / inner_right: the inner end of each grip, where the grip stops and the bare crossbar begins (estimate it if a hand covers it);",
          "- hand_left / hand_right: the middle of the fist of the hand holding the handlebar on that side, where it wraps the bar (null if no hand touches the handlebar on that side).",
        ]
      : []),
    `If the crossbar or the joint cannot be seen clearly, set "visible" to false. Return JSON only: {"visible": boolean, "grip_left": [x, y], "grip_right": [x, y], "joint": [x, y]${hands ? ', "inner_left": [x, y], "inner_right": [x, y], "hand_left": [x, y] | null, "hand_right": [x, y] | null' : ""}}.`,
  ].join("\n");
  const d = (await generate([{ text: prompt }, await jpegPart(image, 1536)], 90_000)) as Record<string, unknown>;
  const pt = (v: unknown): [number, number] | null =>
    Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1000) ? [v[0] / 1000, v[1] / 1000] : null;
  const a = pt(d.grip_left);
  const b = pt(d.grip_right);
  const joint = pt(d.joint);
  if (d.visible !== true || !a || !b || !joint) return null;
  const il = pt(d.inner_left);
  const ir = pt(d.inner_right);
  return hands && il && ir ? { a, b, joint, inner: [il, ir], fists: [pt(d.hand_left), pt(d.hand_right)] } : { a, b, joint };
}

export async function locateSupport(o: { plate: Buffer; productName: string; productNote: string; description: string; sizeHint: string; cast?: boolean }): Promise<SupportSpot | { support: ""; intruders: string[]; box: null; lean: "away" }> {
  const prompt = [
    o.cast
      ? "You are a film set dresser. The image is a film still with the cast already in place; the product is NOT in it yet, so any bicycle or balance bike visible in it is an error and must be listed in intruders. Use the people in the photo as the scale reference: the product's size relative to the child must be realistic."
      : "You are a film set dresser. The image is a location plate without the cast (no people).",
    `The ${o.productName || "product"} (${o.sizeHint}) will be placed leaning against a support, as described: ${o.productNote}`,
    `Shot description: ${o.description}`,
    "Find that support (e.g. a wall, step, porch post) in the image. Then decide where the product stands: both wheels on the floor directly in front of the support surface, viewed roughly from the side, its top touching the support, at the correct perspective scale for its distance from the camera (compare with doors, shelves, bins and floor lines). The product must not overlap the camera-facing area of other large objects.",
    `Also list anything that should NOT be in this image: ${o.cast ? "any person not described in the shot, any repeated or duplicated person, and any" : "any person, animal,"} bicycle, balance bike, scooter or kids' ride-on toy (even partly visible); any larger vehicle (motorcycle, car) that the shot description does not name; and any vehicle that is deformed (wrong number of wheels, wheels not on axles, melted or impossible parts — a motorcycle has exactly 2 wheels); and any vehicle or object that intersects, passes through or is embedded in a wall, door frame, pillar or the floor (part of it vanishing into a solid surface instead of standing fully in front of it, e.g. "摩托车一半嵌在墙里"). Count each vehicle's wheels before judging.`,
    'Return JSON only: {"intruders": string[], "found": boolean, "support": string, "lean": "left" | "right" | "away", "box_2d": [ymin, xmin, ymax, xmax]} with lean the direction, in the image, the product\'s top must tilt to rest on the support ("away" if the support surface is behind the product facing the camera; "left"/"right" if it is a side wall or object beside the product), with intruders short Simplified Chinese phrases (e.g. "多了一辆自行车", "摩托车有三个轮子"), and box_2d the product\'s full bounding box (wheels bottom to handlebar top) in 0–1000 normalized image coordinates. found=false if the described support is not in the image.',
  ].join("\n");
  const [data, broken] = await Promise.all([
    generate([{ text: prompt }, await jpegPart(o.plate, 1536)], 90_000) as Promise<{ intruders?: unknown; found?: unknown; support?: unknown; lean?: unknown; box_2d?: unknown }>,
    vehicleProblems(o.plate),
  ]);
  const intruders = [...(Array.isArray(data.intruders) ? data.intruders.filter((x): x is string => typeof x === "string" && x.trim() !== "") : []), ...broken];
  const none = { support: "" as const, intruders, box: null, lean: "away" as const };
  const lean = data.lean === "left" || data.lean === "right" ? data.lean : "away";
  const b = Array.isArray(data.box_2d) ? data.box_2d.map(Number) : [];
  if (data.found !== true || b.length !== 4 || b.some((v) => !Number.isFinite(v))) return none;
  const [y0, x0, y1, x1] = b.map((v) => Math.min(1, Math.max(0, v / 1000)));
  if (x1 - x0 < 0.02 || y1 - y0 < 0.03) return none;
  return { support: typeof data.support === "string" && data.support ? data.support : "support", intruders, box: { x0, y0, x1, y1 }, lean };
}

/** 按清单审一张关键帧；返回的问题是中文短句，pass=false 即不合格 */
export async function reviewKeyframe(o: { image: Buffer; productRef?: Buffer; zoom?: Buffer; productName: string; productFacts: string; physics: string; description: string; productNote: string }): Promise<VisionReview> {
  const name = o.productName || "product";
  const prompt = [
    "You are a strict film continuity and physics supervisor reviewing a generated still for a live-action commercial short film. Only report real problems that are clearly visible; no style opinions.",
    `Image 1 is the still.${o.productRef ? ` Image 2 is a studio render of the real ${name} (${o.productFacts}).` : ` The product is the ${name} (${o.productFacts}).`}${o.zoom ? ` Image ${o.productRef ? 3 : 2} is a close-up crop of image 1 around the ${name}: use it to judge its tires touching the floor, its lean and whether its handlebar or saddle touches the support.` : ""}`,
    `Shot description: ${o.description}`,
    `How the ${name} should appear: ${o.productNote}`,
    "Checklist:",
    "1. Every vehicle in the frame (bikes, motorcycles, cars, strollers) has a correct, undistorted structure: correct number of wheels, round wheels attached to the frame, plausible parts and plausible size relative to the people.",
    `2. Exactly one ${name}; every person appears exactly once; no duplicated, merged or ghosted figures or objects.`,
    `3. The ${name} obeys its physics (${o.physics || "no kickstand, cannot stand by itself"}): it is held, ridden or pushed, or leans on a support that its handlebar or saddle visibly touches, or lies on the ground. It must not stand upright unsupported, and must not appear to lean on an object that is actually in front of or behind it with a gap.`,
    `4. If a person holds or rides the ${name}: hands really grip the handlebar grips, a rider really sits on the saddle, feet are on the ground or lifted; scale between child and ${name} is plausible.`,
    `5. Both tires of the ${name} touch the ground with contact shadows, unless a person lifts it.`,
    "6. Human anatomy is correct (hands, fingers, limbs, faces), and adults and children are scaled correctly to each other and to the scene.",
    "7. The location reads as a real North American suburban setting consistent with the description.",
    "8. No garbled text, watermarks or extra logos on the product; a clearly visible logo of another brand on people's clothes or shoes (e.g. a Nike swoosh, Adidas stripes) is an issue that starts with \"别家商标：\" (plain unbranded clothes and shoes are fine).",
    "Before judging, look closely at every vehicle: count its visible wheels and check each wheel is a separate round wheel on its own axle (a motorcycle has exactly 2 wheels, front and rear; watch for an extra wheel hidden behind people or other objects).",
    'Return JSON only: {"vehicles": [{"name": string, "wheels": number, "ok": boolean, "problem": string}], "pass": boolean, "issues": string[]}. Each issue is ONE short sentence in Simplified Chinese naming the object and the problem (e.g. "摩托车有三个轮子"); include every vehicle problem in issues too. pass must be false if there is any issue.',
  ].join("\n");
  const parts: Part[] = [{ text: prompt }, await jpegPart(o.image, 1536)];
  if (o.productRef) parts.push(await jpegPart(o.productRef, 768));
  if (o.zoom) parts.push(await jpegPart(o.zoom, 1024));
  const data = (await generate(parts, 120_000)) as { pass?: unknown; issues?: unknown; vehicles?: unknown };
  const issues = Array.isArray(data.issues) ? data.issues.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()) : [];
  if (Array.isArray(data.vehicles))
    for (const v of data.vehicles as { name?: unknown; ok?: unknown; problem?: unknown }[])
      if (v?.ok === false && !issues.length) issues.push(`${typeof v.name === "string" ? v.name : "车辆"}结构有问题${typeof v.problem === "string" && v.problem ? `：${v.problem}` : ""}`);
  return { pass: data.pass === true && issues.length === 0, issues };
}

/** 3D 场景匹配用的几何线索（像素坐标）：墙脚线、空白段、侧墙脚线、已知高度的参照物、地平线 */
export async function locateGeometry(o: { plate: Buffer; support: string; width: number; height: number }): Promise<import("./scene-geometry").SceneGeom | null> {
  const prompt = [
    "You are a VFX matchmove artist preparing this location photo for 3D camera matching. Be precise; coordinates are [y, x] normalised to 0-1000.",
    `Support surface: ${o.support}.`,
    'Return JSON only: {"horizon": number | null, "wall_base": [[y, x], [y, x]], "clear_span": [[y, x], [y, x]] | null, "side_base": [[y, x], [y, x]] | null, "refs": [{"name": string, "height_m": number, "top": [y, x], "bottom": [y, x]}]}',
    "horizon: image row of the true horizon / camera eye level (null if you cannot judge).",
    "wall_base: two points far apart on the straight line where that support wall meets the floor.",
    "clear_span: the part of wall_base in front of which the wall is bare and the floor is empty, wide enough for a small children's bike to lean there.",
    "side_base: the floor line of a different wall perpendicular to it, if one is visible, else null.",
    "refs: 1-4 upright things standing on the same floor whose real height you know well (interior door 2.03 m, garage door opening 2.13 m, adult man 1.78 m, adult woman 1.63 m, 3-4 year old child 0.98 m, kitchen counter 0.91 m, car wheel 0.66 m, motorcycle wheel 0.64 m, motorcycle handlebar top 1.1 m); bottom = exactly where it touches the floor, top = the point directly above it at that height. Only use things whose bottom is on that same main floor and whose top is inside the frame: skip doors raised on steps, landings or curbs, and anything cut off by the frame edge.",
  ].join("\n");
  const data = (await generate([{ text: prompt }, await jpegPart(o.plate, 1536)], 90_000)) as Record<string, unknown>;
  const pt = (v: unknown) => (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number") ? { x: (v[1] / 1000) * o.width, y: (v[0] / 1000) * o.height } : null);
  const line = (v: unknown) => {
    if (!Array.isArray(v) || v.length !== 2) return null;
    const a = pt(v[0]), b = pt(v[1]);
    return a && b ? ([a, b] as [{ x: number; y: number }, { x: number; y: number }]) : null;
  };
  const wallBase = line(data.wall_base);
  if (!wallBase) return null;
  const refs = (Array.isArray(data.refs) ? data.refs : [])
    .map((r: { name?: unknown; height_m?: unknown; top?: unknown; bottom?: unknown }) => ({ name: String(r.name ?? ""), heightM: Number(r.height_m), top: pt(r.top), bottom: pt(r.bottom) }))
    .filter((r): r is { name: string; heightM: number; top: { x: number; y: number }; bottom: { x: number; y: number } } => !!r.top && !!r.bottom && r.heightM > 0.2 && r.heightM < 4 && r.top.y > 0.01 * o.height && r.bottom.y < 0.99 * o.height && r.bottom.y - r.top.y > 0.02 * o.height);
  return {
    horizonY: typeof data.horizon === "number" ? (data.horizon / 1000) * o.height : null,
    wallBase,
    clearSpan: line(data.clear_span),
    sideBase: line(data.side_base),
    refs,
  };
}

/** 规则 #1 逐零件比对看几遍图（多数票） */
const PRODUCT_VOTES = 3;
const FRAME_PARTS = "handlebar stem, handlebar crossbar, seat backrest (its shape, its width compared with the seat, how high its top is compared with the handlebar, and any hole in it), front basket, rear basket, pedals and cranks, wheels (count and sizes), frame tube, front fender, logo, extra parts (anything the real product does not have, e.g. a tall parent push handle or push bar, a canopy; same = \"no\" if any is there)";

/** 逐零件结果 → 违反规则 #1 的问题。看几遍图投票：同一个零件至少 minVotes 遍都说「看得清、明显不一样」才算，单次看图的误报和漏报互相抵消 */
export function frameProductIssues(runs: unknown[], minVotes = Math.floor(runs.length / 2) + 1): string[] {
  const votes = new Map<string, { n: number; note: string }>();
  for (const parts of runs) {
    if (!Array.isArray(parts)) continue;
    const seen = new Set<string>();
    for (const p of parts as { part?: unknown; visible?: unknown; same?: unknown; note?: unknown }[]) {
      if (!p || typeof p !== "object" || p.visible !== "clear" || p.same !== "no") continue;
      const part = String(p.part ?? "零件").toLowerCase().trim();
      if (seen.has(part)) continue;
      seen.add(part);
      const v = votes.get(part) ?? { n: 0, note: typeof p.note === "string" && p.note.trim() ? p.note.trim() : `${part}和实物不一样` };
      v.n++;
      votes.set(part, v);
    }
  }
  return [...votes.values()].filter((v) => v.n >= minVotes).map((v) => v.note).slice(0, 8);
}

const SCRIPTED_ACTION_RULE = "Treat an explicitly scripted action, gaze or expression (for example, a child smiling at the camera) as intentional, not a continuity, posing or realism defect. This does not excuse impossible anatomy, unsupported products, or a filming hand obscuring the product.";
type ShortFrameReview = { image: Buffer; productName: string; productFacts: string; framePrompt: string; description: string; facts3d: string; holiday: string; noBox: boolean; filmer?: string; selfie?: boolean; car?: { person: string }; groundMax?: number; productRefs?: Buffer[]; refNotes?: string[]; cadRender?: Buffer; grayRender?: Buffer; realismRef?: Buffer };

export function shortFrameCheckPrompt(o: Omit<ShortFrameReview, "image">): string {
  const name = o.productName || "product";
  return o.car
    ? [
        "You check a generated first frame of a TikTok video against what it was supposed to show. Only report real, clearly visible problems; no style opinions.",
        `Image prompt that was used: ${o.framePrompt}`,
        `Shot description (Chinese): ${o.description}`,
        SCRIPTED_ACTION_RULE,
        "Checklist:",
        `1. Exactly one person: ${o.car.person}. They sit in the driver's seat of a parked car taking a front-camera selfie (arm toward the camera, looking into the lens). Nobody else, nobody duplicated.`,
        "2. Their age, gender, hair and clothes match that description.",
        `3. Must not appear anywhere: the ${name}, any tricycle, bike, stroller or ride-on toy, any box or packaging, the phone itself, garbled text, watermarks.`,
        `4. Human anatomy is correct (hands, fingers, limbs, faces). ${FILMER_HAND_FRAME_CHECK} ${HAND_WIDTH_CHECK}`,
        'Return JSON only: {"pass": boolean, "issues": string[], "filmerHandWidthPct": number | null}. Each issue is ONE short sentence in Simplified Chinese naming who or what and the problem (e.g. "画面里出现了三轮车").',
      ].join("\n")
    : [
    `You check a generated first frame of a TikTok product video against what it was supposed to show. Only report real, clearly visible problems; no style opinions${o.realismRef ? " except item 10" : ""}.`,
    `Product: ${name} (${o.productFacts}).`,
    `Image prompt that was used: ${o.framePrompt}`,
    `Shot description (Chinese): ${o.description}`,
    `3D blocking (the truth for people, poses, product direction and camera): ${o.facts3d}`,
    SCRIPTED_ACTION_RULE,
    o.filmer ? `The person filming (what the prompt allows of them in frame): ${o.filmer}` : "",
    `Holiday: ${o.holiday}.`,
    "Checklist:",
    "1. People: the number of people and who they are (adult/child, boy/girl) match the 3D blocking; nobody extra, nobody missing, nobody duplicated.",
    `2. Poses: anyone riding sits on the saddle with both hands on the handlebar grips, unless the 3D blocking gives that rider's hands another action (reaching out, touching, pointing, waving): then the hands do that${o.facts3d.includes("pedal") ? " and both feet on the pedals at opposite ends of the crank (180° apart; both pedals at the same spot is wrong; seen from straight in front or behind, both at the same height is fine)" : ""}; standing, crouching or pointing people do what the blocking says; a hand the blocking puts on a handlebar grip visibly holds that grip at the very end of the crossbar (a hand on the bare tube between the grips, with a grip left empty, is an issue). A still frame cannot show motion: clapping, waving, walking or riding forward only needs to be plausible as the start of that action, so never report someone "not clapping / not waving". Showing more of a person than the blocking (a full head where the blocking crops it) is fine, not an issue.`,
    `3. The ${name} faces the way the blocking says (front toward camera / three-quarter / side) and is plausibly sized next to the people.`,
    o.productRefs?.length && !o.cadRender && !o.car
      ? `4. Exactly one ${name}, not duplicated; its parts and structure are judged only in "parts" (4b), never in "issues".`
      : `4. Exactly one ${name}, with the correct structure (count the wheels, round wheels on axles, no melted or missing parts, no extra parts the real product does not have such as a parent push handle or push bar).`,
    ...(o.productRefs?.length
      ? [
          `4b. Compare the ${name} part by part with the real product in the reference photos (the images after the still, each labelled with its view; for each part use the photo whose view is closest to the still). Judge each part from THIS camera angle. Fill "parts" with one entry for each of: ${FRAME_PARTS}. visible = "clear" only if that part's shape is plainly visible in the still; a part seen edge-on, from behind, too small to make out, hidden by a person or cut by the frame edge is "partly" or "hidden": a backrest seen from the side shows only its edge, so its hole is not visible; when the product is under about a quarter of the frame height, small parts (pedals, cranks, holes, logo) are not "clear". Count every wheel, including any small extra wheel under the frame. same = "no" only if a clearly visible part is plainly different from the real product: missing, extra, wrong count or position, straight where the real one clearly bends, bent the other way, solid where the real one has a hole that faces the camera here; a handlebar crossbar that is bent, tilted, or turned so it is not square to the front wheel (unless a rider is steering) is "no"; so is a T-shaped handlebar whose stem does not meet the crossbar at its middle, or whose two halves look clearly unequal in length beyond normal perspective. For each part first write "expect": how that part looks in the reference photo taken from the closest angle (e.g. the backrest is a ring with a big see-through oval hole, so the background shows through it), then "seen": how it looks in the still, then decide. A stem that rises straight and curves only near the top is a bent stem. Small differences in curvature, perspective, light or detail are "yes"; if not sure, "unsure".`,
        ]
      : []),
    ...(o.cadRender
      ? [
          `4c. The image right after the still is the exact factory CAD model of the ${name} rendered from this shot's camera angle (it may be gray or plain). The ${name} in the still must have exactly this shape: report every part whose shape, bend, proportion, hole, size or position differs from the CAD render. Colors may differ.`,
        ]
      : []),
    ...(o.grayRender && !o.cadRender && !o.car
      ? [
          `4d. The image right after the still is a rough gray 3D model of the ${name} from this shot's camera angle: ignore its part shapes, but the handlebar in the still must sit like this one: the stem meets the crossbar at the same place and the crossbar has the same angle (parallel to the rear axle). A handlebar turned or offset compared with it is an issue for the product.`,
        ]
      : []),
    o.holiday === "none" ? "5. No holiday decorations, Christmas trees or holiday outfits. Gifts, gift bows or wrapping only where the shot text above asks for them (e.g. a red bow tied on the product for a gift is correct)." : `5. The holiday look (${o.holiday}) is present and does not cover the product.`,
    `6. Must not appear: the person filming (body parts that the "person filming" line above allows at the frame edge, e.g. slipper toes or a hand, are allowed and are never an extra person; ${FILMER_HAND_FRAME_CHECK} ${HAND_WIDTH_CHECK}; a loose shoe or toy lying on the ground is a prop, not an extra person)${o.noBox ? ", any box, packaging or wrapping" : ""}, garbled text, watermarks, extra logos on the product; a clearly visible logo of another brand on people's clothes or shoes (e.g. a Nike swoosh, Adidas stripes) is an issue that starts with \"别家商标：\" (plain unbranded clothes and shoes are fine).`,
    "7. Human anatomy is correct (hands, fingers, limbs, faces).",
    `8. Framing like a parent's phone video: empty ground or floor below the lowest wheel or foot takes at most about ${o.groundMax ?? 20}% of the frame height; the ${name} (with its rider, if any) is not tiny; an adult next to the product is not shown full-length standing while the ${name} is a small object at their feet.`,
    o.selfie ? "9. Looking into the lens is expected in a selfie." : "9. Report looking straight into the lens only if neither the shot description nor the frame notes calls for it.",
    o.realismRef
      ? '10. Realism: the LAST image is a real phone photo a parent took (different place, people and product; use it only for how real footage looks). The still must look just as much like an ordinary candid phone snapshot. Report, as issues starting with "真实感：", only clear signs it looks like an ad, catalog shot or AI render: sunbeams, glowing windows or golden rim light; a showroom-clean room; perfectly centered, symmetric framing; unscripted model-like posing or beaming; waxy, plastic or airbrushed skin; an over-sharp HDR look. Never report that its content differs from that reference.'
      : "",
    o.productRefs?.length
      ? 'Return JSON only: {"pass": boolean, "issues": string[], "filmerHandWidthPct": number | null, "parts": [{"part": string, "expect": string, "seen": string, "visible": "clear" | "partly" | "hidden", "same": "yes" | "no" | "unsure", "note": string}]}. Each issue is ONE short sentence in Simplified Chinese naming who or what and the problem (e.g. "小孩的脚没有踩在脚踏上", "产品下面空地太多，约占画面 40%"); product part differences go only in "parts", whose "note" is one short Simplified Chinese sentence saying what differs (empty if same is "yes").'
      : 'Return JSON only: {"pass": boolean, "issues": string[], "filmerHandWidthPct": number | null, "product": string[]}. Each issue is ONE short sentence in Simplified Chinese naming who or what and the problem (e.g. "小孩的脚没有踩在脚踏上", "产品下面空地太多，约占画面 40%"). "product" repeats only the issues where the product itself differs from the real product (a part missing, extra, bent, reshaped, resized or moved); a part hidden by a person or the frame edge is not an issue.',
  ].filter(Boolean).join("\n");
}

/** 短视频首帧：对照提示词和 3D 摆位看图，只报明显看得出的不一致 */
export async function reviewShortFrame(o: ShortFrameReview): Promise<VisionReview> {
  const name = o.productName || "product";
  const refs = o.car ? [] : (o.productRefs ?? []).slice(0, 5);
  const parts = [{ text: shortFrameCheckPrompt(o) }, await jpegPart(o.image, 1536)];
  if (o.cadRender && !o.car) parts.push({ text: `Exact factory CAD render of the ${name} from this shot's camera angle:` }, await jpegPart(o.cadRender, 1024));
  else if (o.grayRender && !o.car) parts.push({ text: `Rough gray 3D model of the ${name} from this shot's camera angle (only for how the handlebar sits):` }, await jpegPart(o.grayRender, 1024));
  for (const [i, r] of refs.entries()) parts.push({ text: `Reference photo ${i + 1} of the real ${name}${o.refNotes?.[i] ? ` (${o.refNotes[i]})` : ""}:` }, await jpegPart(r, 1024));
  if (o.realismRef && !o.car) parts.push({ text: "Real phone photo by a parent, for realism only (item 10):" }, await jpegPart(o.realismRef, 768));
  type Raw = { pass?: unknown; issues?: unknown; product?: unknown; parts?: unknown; filmerHandWidthPct?: unknown };
  const perPart = !!o.productRefs?.length && !o.cadRender && !o.car;
  const [data, ...more] = (await Promise.all(Array.from({ length: perPart ? PRODUCT_VOTES : 1 }, () => generate(parts, 120_000)))) as Raw[];
  const strs = (a: unknown) => (Array.isArray(a) ? a.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()).slice(0, 8) : []);
  // 逐零件：只有看得清、而且明显不一样的零件才算违反规则 #1；看不清、被挡、拿不准的不算
  const product = perPart ? frameProductIssues([data, ...more].map((d) => d.parts)) : strs(data.product);
  const issues = [...new Set([...withHandWidth(strs(data.issues), data.filmerHandWidthPct), ...product])];
  // 逐零件投票时，第一遍的 pass 可能只是因为被投掉的零件问题，以投票后的问题清单为准
  return { pass: (perPart || data.pass === true) && issues.length === 0, issues, product };
}

type ShortVideoReview = { frames: { t: number; img: Buffer }[]; productRef: Buffer | null; productName: string; productFacts: string; productAbsent: boolean; physics?: string; shotText?: string };

export function shortVideoCheckPrompt(o: Omit<ShortVideoReview, "frames" | "productRef">): string {
  const name = o.productName || "product";
  return (o.productAbsent
    ? [
        "You check a generated TikTok selfie clip, given frames sampled every 0.5 s. Only report real, clearly visible problems; no style opinions.",
        `1. The ${name}, any tricycle, bike, stroller or ride-on toy must never appear in any frame.`,
        "2. It is the same person in every frame: face, hair and clothes do not change; nobody else appears.",
        "3. Human anatomy is correct (hands, fingers, limbs, faces); no garbled text or watermarks.",
        `4. ${FILMER_HAND_VIDEO_CHECK}`,
      ]
    : [
        "You check a generated TikTok product clip, given frames sampled every 0.5 s and a reference photo of the real product. Only report real, clearly visible problems; no style opinions.",
        `Product: ${name} (${o.productFacts}).`,
        "A prop explicitly called for in the shot text (e.g. a red gift bow tied on the product) is not an extra product part.",
        "1. In EVERY frame where the product is visible, compare it with the reference photo and with the first frame: count the wheels and how many are at the back; every part in the reference (baskets, seat and backrest, fender, pedals, handlebar) is still there and no part appears that the reference does not have (e.g. a tall parent push handle or push bar, or a backrest that grows taller); the two pedals stay at opposite ends of the crank, 180° apart, never both at the same spot (seen from straight in front or behind, level pedals left and right are normal; unless someone pedals, the crank stays where it is in the first frame); the handlebar and front wheel turn together: report a handlebar that turns while the visible front wheel, or the pedals on its hub, keep pointing the same way; nothing melts, merges, bends, duplicates, disappears or changes size relative to the rest of the product; colors and logo stay the same.",
        "2. A part that is only hidden behind a person or cut by the frame edge is fine.",
        "3. People keep the same face, hair and clothes in every frame; nobody appears or vanishes; anatomy is correct.",
        "4. No glowing spots, flashes, garbled text or watermarks. Logo text: if the logo on the product is large enough to read in the first frame, it must read the same letters in every later frame; report it if the letters change or turn into gibberish (e.g. KRIDDO becoming PNDDS). If it is too small to read, do not judge it.",
        "5. If the product moves, it only moves forward: front wheel first, in the direction its front end points. Judge it against the ground and background (when the camera follows it, the background slides the opposite way). Report it if it rolls backward (rear wheels leading) or slides sideways.",
        "6. The product stays in view: report it if a hand, arm or person covers most of the product for 1 second or longer (for example the filming person's hand moving in front of it), or if the product leaves the frame.",
        "7. The person filming stands in one place: report it if the camera clearly moves closer or zooms in (the product or the people become clearly bigger, about 1.3 times or more, and the room around them leaves the frame) or moves far away.",
        `8. The product obeys its physics (${o.physics || "no kickstand, cannot stand by itself"}): in every frame it is ridden, held by a hand that visibly grips it, pushed, leaning on a support it visibly touches, or lying on the ground. Report the time if it stands upright with nobody touching it.`,
        `9. ${FILMER_HAND_VIDEO_CHECK}`,
      ]
  ).concat(
    ...(o.shotText ? [`Scripted shot actions: ${o.shotText}`] : []),
    SCRIPTED_ACTION_RULE,
    `${HAND_WIDTH_CHECK} For video, give the widest visible hand in all supplied frames and its time in filmerHandTime. Report a scripted point made with an open palm as the wrong hand gesture.`,
    'Speed (never an issue, only fill "slow"): the frames are 0.5 s apart. From how far people walk, how fast hands, heads and the product move between frames, judge whether the clip plays slower than real life (a small child takes about 2 steps per second; turning the head takes about 0.3 s). "slow" = how many times slower than real life it looks: 1 = real-time speed, 1.2 = a little slow, 1.5 = clear slow motion.',
    'Return JSON only: {"pass": boolean, "issues": string[], "filmerHandWidthPct": number | null, "filmerHandTime": number | null, "slow": number}. Each issue is ONE short sentence in Simplified Chinese that starts with the time, e.g. "第 2.5 秒起：右后轮不见了"; filming-hand issues start with "拍摄者的手：" and include the time, e.g. "拍摄者的手：第 2 秒起，手指数量变化".',
  ).join("\n");
}

/** 短视频成片：按时间截的帧 + 真实产品照，查产品有没有变形、零件消失，人有没有变脸 */
export async function reviewShortVideo(o: ShortVideoReview): Promise<VisionReview & { slow?: number }> {
  const parts: Part[] = [{ text: shortVideoCheckPrompt(o) }];
  if (o.productRef && !o.productAbsent) parts.push({ text: "Reference photo of the real product:" }, await jpegPart(o.productRef, 1024));
  for (const fr of o.frames) parts.push({ text: `Frame at ${fr.t.toFixed(1)} s:` }, await jpegPart(fr.img, 768));
  const data = (await generate(parts, 180_000)) as { pass?: unknown; issues?: unknown; slow?: unknown; filmerHandWidthPct?: unknown; filmerHandTime?: unknown };
  const t = typeof data.filmerHandTime === "number" && Number.isFinite(data.filmerHandTime) && data.filmerHandTime >= 0 ? data.filmerHandTime : undefined;
  const issues = withHandWidth(Array.isArray(data.issues) ? data.issues.filter((x): x is string => typeof x === "string" && !!x.trim()) : [], data.filmerHandWidthPct, t);
  const slow = typeof data.slow === "number" && Number.isFinite(data.slow) ? Math.round(Math.min(1.5, Math.max(1, data.slow)) * 10) / 10 : undefined;
  return { pass: data.pass === true && !issues.length, issues, ...(slow ? { slow } : {}) };
}

export type HandFrame = { t: number; box: [number, number, number, number] | null; digits: number | null; cut: boolean; arm: boolean; covers: boolean };

/** 拍摄者的手单独量：每帧只问这只手的框、手指数、露没露胳膊、挡没挡人，由程序判断（一次问一堆规则时模型常漏报） */
export async function measureFilmerHand(frames: { t: number; img: Buffer }[], side: "left" | "right"): Promise<HandFrame[]> {
  const gap = frames.length > 1 ? frames[1].t - frames[0].t : 0.25;
  const prompt = [
    `These are ${frames.length} frames of one phone clip in time order, ${gap} s apart. The person filming may have their free ${side} hand in view, entering from the bottom-${side} corner of the frame. Look ONLY at that filming hand, never at the hands of people in the scene.`,
    "For EACH frame return one object:",
    "- t: the frame time in seconds;",
    "- box: [x0, y0, x1, y1], the tight box around the filming hand from the wrist crease to the fingertips (do not include the forearm or sleeve), as fractions 0–1 of the frame width and height (x from the left edge, y from the top edge); null if the hand is not visible;",
    "- digits: how many digits (thumb plus fingers) you can see on that hand; null if the hand is not visible;",
    "- cut: true if any digit may be cut off by the frame edge, hidden behind the hand itself or an object, or blurred too much to count;",
    "- arm: true if more than a short piece of wrist shows, i.e. a forearm or sleeve longer than the hand itself;",
    "- covers: true if the filming hand or arm covers part of a person (face or body) or of the product.",
    'Return JSON only: {"frames": [{"t": number, "box": [number, number, number, number] | null, "digits": number | null, "cut": boolean, "arm": boolean, "covers": boolean}]}, exactly one object per frame, in order.',
  ].join("\n");
  const parts: Part[] = [{ text: prompt }];
  for (const fr of frames) parts.push({ text: `Frame at ${fr.t.toFixed(2)} s:` }, await jpegPart(fr.img, 512));
  const data = (await generate(parts, 180_000)) as { frames?: unknown };
  const rows = Array.isArray(data.frames) ? data.frames : [];
  if (rows.length < frames.length * 0.8) throw new Error(`拍摄者的手只量回 ${rows.length}/${frames.length} 帧`);
  return frames.map((fr, i) => {
    const r = (rows[i] ?? {}) as Record<string, unknown>;
    const b = Array.isArray(r.box) && r.box.length === 4 && r.box.every((x) => typeof x === "number" && Number.isFinite(x)) ? (r.box as number[]).map((x) => Math.min(1, Math.max(0, x > 1.5 ? x / 1000 : x))) : null;
    const box = b && b[2] > b[0] && b[3] > b[1] ? ([b[0], b[1], b[2], b[3]] as [number, number, number, number]) : null;
    return { t: fr.t, box, digits: box && typeof r.digits === "number" ? Math.round(r.digits) : null, cut: r.cut === true, arm: !!box && r.arm === true, covers: !!box && r.covers === true };
  });
}

const sec = (t: number) => `第 ${Math.round(t * 10) / 10} 秒`;

/** 按量出来的每帧数据判断拍摄者的手：太大、变大、抬太高、露胳膊、挡人、手指数、定住不动、挥手没挥起来 */
export function filmerHandIssues(frames: HandFrame[], act: "point" | "wave" | "reach" | null): string[] {
  const vis = frames.filter((f): f is HandFrame & { box: [number, number, number, number] } => !!f.box);
  if (!vis.length) return [];
  const out: string[] = [];
  const P = "拍摄者的手：";
  const badDigits = (f: HandFrame | undefined) =>
    !!f?.box && f.digits != null && (f.digits > 5 || (f.digits < 5 && !f.cut));
  for (let i = 0; i < frames.length - 1; i++) {
    const frame = frames[i];
    if (!badDigits(frame) || !badDigits(frames[i + 1]) || frame.digits == null) continue;
    out.push(`${P}${sec(frame.t)}手指数量不对（${frame.digits} 根）`);
    break;
  }
  const w = (f: (typeof vis)[number]) => f.box[2] - f.box[0];
  const size = (f: (typeof vis)[number]) => Math.max(f.box[2] - f.box[0], f.box[3] - f.box[1]);
  const wide = vis.find((f) => filmerHandWidthIssue(w(f) * 100, f.t) !== null);
  const wideIssue = wide && filmerHandWidthIssue(w(wide) * 100, wide.t);
  if (wideIssue) out.push(wideIssue);
  const base = [...vis.slice(0, 3).map(size)].sort((a, b) => a - b)[Math.min(1, vis.slice(0, 3).length - 1)];
  const grown = vis.find((f) => size(f) > base * 1.4);
  if (grown) out.push(`${P}${sec(grown.t)}手变大到 ${(size(grown) / base).toFixed(1)} 倍，像在伸向镜头`);
  const high = vis.find((f) => f.box[1] < 0.5);
  if (high) out.push(`${P}${sec(high.t)}手抬到了画面中间以上`);
  const run = (key: "arm" | "covers") => frames.find((f, i) => f[key] && frames[i + 1]?.[key]);
  const arm = run("arm");
  if (arm) out.push(`${P}${sec(arm.t)}起露出了一大截胳膊`);
  const cov = run("covers");
  if (cov) out.push(`${P}${sec(cov.t)}起手挡住了人或产品`);
  const c = (f: (typeof vis)[number]) => [(f.box[0] + f.box[2]) / 2, (f.box[1] + f.box[3]) / 2];
  for (let i = 0; i < vis.length; i++) {
    let j = i;
    while (j + 1 < vis.length && vis[j + 1].t - vis[j].t < 0.6 && Math.max(...vis.slice(i, j + 2).map((f) => Math.hypot(c(f)[0] - c(vis[i])[0], c(f)[1] - c(vis[i])[1]))) < 0.03) j++;
    if (vis[j].t - vis[i].t >= 2) {
      out.push(`${P}${sec(vis[i].t)}到 ${Math.round(vis[j].t * 10) / 10} 秒手定住不动`);
      break;
    }
  }
  if (act === "wave") {
    let turns = 0, dir = 0, anchor = c(vis[0])[0];
    for (const f of vis.slice(1)) {
      const d = c(f)[0] - anchor;
      if (Math.abs(d) < 0.02) continue;
      const s = Math.sign(d);
      if (dir && s !== dir) turns++;
      dir = s;
      anchor = c(f)[0];
    }
    if (turns < 2) out.push(`${P}整段没有左右挥起来（只来回了 ${turns} 次）`);
  }
  return out;
}

type Dir = "left" | "right" | "toward" | "away";
const OPPOSITE: Record<Dir, Dir> = { left: "right", right: "left", toward: "away", away: "toward" };

/** 车有没有倒着走：分别问车头朝哪、车往哪走（看背景参照物），程序比较；一次问「有没有倒退」模型常看不出来 */
export async function checkMoveDirection(frames: { t: number; img: Buffer }[]): Promise<string | null> {
  if (frames.length < 3) return null;
  const pick = [frames[0], frames[Math.floor(frames.length / 2)], frames[frames.length - 1]];
  const prompt = [
    "These are 3 frames of one phone clip in time order (first, middle, last). Answer about the tricycle (or other ride-on product) only.",
    'facing: which way its FRONT (front wheel and handlebar) points in the image: "left", "right", "toward" (the camera), "away", or "unclear".',
    'moved: how the tricycle itself moved over the ground from the first to the last frame. First look at how fixed things shift between the frames (houses, poles, trees, furniture, rug patterns, toys and lines on the floor), then judge the tricycle against them, never against the frame edges. If it moved less than about one wheel width against them, answer "none": if the camera pans to follow it, the background slides the opposite way, so the tricycle moved opposite to the background. One of "left", "right", "toward", "away", "none", "unclear".',
    'Return JSON only: {"facing": string, "moved": string}.',
  ].join("\n");
  const parts: Part[] = [{ text: prompt }];
  for (const f of pick) parts.push({ text: `Frame at ${f.t} s:` }, await jpegPart(f.img, 768));
  const d = (await generate(parts, 120_000)) as { facing?: unknown; moved?: unknown };
  const facing = d.facing as Dir, moved = d.moved as Dir;
  if (!(facing in OPPOSITE) || !(moved in OPPOSITE)) return null;
  return OPPOSITE[facing] === moved ? `全程：车在倒着走（车头朝${ZH[facing]}，车却往${ZH[moved]}移动），三轮车只能车头在前往前走` : null;
}
const ZH: Record<Dir, string> = { left: "左", right: "右", toward: "镜头", away: "远处" };
