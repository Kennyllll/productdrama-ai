import type { ShortShot, ShortVideo } from "@/lib/shorts";

// 画布模式：一块自由白板。卡片位置、便签、版本卡和用户拉的镜头连线存在视频数据里（canvas 字段），
// 产品 / 家庭 / 场景跟镜头的连线不存，按镜头数据现画（连到别的卡才会真的改镜头）。纯函数，页面和服务器都能用

export type CanvasKind = "shot" | "version" | "product" | "family" | "scene" | "note" | "preview";

export interface CanvasNode {
  id: string;
  kind: CanvasKind;
  /** shot / version = 镜头 id；version 另带 job = 首帧任务 id；family = 家庭位；scene = 场地 id */
  ref?: string;
  job?: string;
  x: number;
  y: number;
  /** 便签文字 */
  text?: string;
}

/** 用户拉的线：上一镜「结尾」→ 下一镜「开头」 */
export interface CanvasEdge {
  from: string;
  to: string;
}

export interface CanvasState {
  nodes: CanvasNode[];
  seq: CanvasEdge[];
}

export function canvasViewportForBounds(bounds: { minX: number; minY: number; maxX: number; maxY: number }, width: number, height: number) {
  const boundsW = Math.max(1, bounds.maxX - bounds.minX);
  const boundsH = Math.max(1, bounds.maxY - bounds.minY);
  const zoom = Math.max(0.75, Math.min(1, Math.min((width - 48) / boundsW, (height - 120) / boundsH)));
  return { x: 24 - bounds.minX * zoom, y: 80 - bounds.minY * zoom, zoom };
}

export interface CanvasFamily {
  slot: string;
  name: string;
  members: { name: string; age: number; img: string | null }[];
}

export interface CanvasScene {
  id: string;
  name: string;
  outdoor: boolean;
  img: string | null;
}

export type CardTone = "done" | "busy" | "attention" | "idle";

export interface CardStatus {
  text: string;
  tone: CardTone;
  why?: string;
  button: string;
}

export function canvasCardStatus(
  shots: ShortShot[],
  auto: ShortVideo["autopilot"],
  running: Record<string, { kind: "frame" | "video"; error?: string }>,
): Record<string, CardStatus> {
  const ordered = [...shots.filter((shot) => !shot.hook), ...shots.filter((shot) => shot.hook)].filter((shot) => !shot.endCard);
  const activeId = ordered.find((shot) => shot.stage !== "accepted")?.id;
  const result: Record<string, CardStatus> = {};

  for (const shot of shots) {
    if (shot.endCard) continue;
    if (shot.stage === "accepted") {
      result[shot.id] = { text: "做好了", tone: "done", button: "看这一镜的视频" };
      continue;
    }

    const run = running[shot.id];
    if (run?.error) {
      result[shot.id] = { text: "生成遇到问题", tone: "attention", why: run.error, button: "查看生成问题" };
      continue;
    }
    if (run) {
      result[shot.id] = { text: run.kind === "frame" ? "正在生成第一张画面" : "正在生成视频", tone: "busy", button: "查看这一镜的进度" };
      continue;
    }
    if (auto?.status === "paused" && activeId === shot.id) {
      result[shot.id] = { text: "自动制作已暂停", tone: "attention", why: auto.why, button: "查看暂停原因" };
      continue;
    }
    if (auto?.status === "running") {
      if (activeId !== shot.id) {
        result[shot.id] = { text: "等前面的镜头", tone: "idle", button: "打开这一镜" };
        continue;
      }
      const text: Record<ShortShot["stage"], string> = {
        draft: "摆 3D",
        comp_ok: "出图中",
        frame_ready: "检查图",
        frame_ok: "出视频中",
        video_ready: "检查视频",
        accepted: "做好了",
      };
      result[shot.id] = { text: text[shot.stage], tone: "busy", button: "查看这一镜的进度" };
      continue;
    }

    if ((shot.stage === "draft" || shot.stage === "comp_ok") && !shot.frameJobId) {
      result[shot.id] = { text: "还没做", tone: "idle", button: "打开这一镜" };
    } else if (shot.stage === "frame_ready" || shot.stage === "video_ready") {
      result[shot.id] = shot.stage === "frame_ready"
        ? { text: "等你检查第一张画面", tone: "attention", button: "检查第一张画面" }
        : { text: "等你检查视频", tone: "attention", button: "看这一镜的视频" };
    } else {
      result[shot.id] = { text: "第一张画面已做好", tone: "idle", button: "打开这一镜" };
    }
  }

  return result;
}

export interface CanvasInputs {
  shotIds: string[];
  /** 镜头 id → 已完成的首帧任务 id（版本卡只能指这些） */
  frames: Record<string, string[]>;
  familySlots: string[];
  sceneIds: string[];
}

const KINDS: CanvasKind[] = ["shot", "version", "product", "family", "scene", "note", "preview"];
const num = (x: unknown, d: number) => (typeof x === "number" && Number.isFinite(x) ? Math.max(-1e5, Math.min(1e5, Math.round(x))) : d);
const str = (x: unknown, max: number) => (typeof x === "string" ? x.slice(0, max) : undefined);

export const nodeId = (kind: CanvasKind, ref?: string, job?: string) => (kind === "version" ? `version:${ref}:${job}` : ref ? `${kind}:${ref}` : kind);

/** 存库前清洗：只留认识的字段，限长、限个数 */
export function cleanCanvas(v: unknown): CanvasState {
  const o = (v && typeof v === "object" ? v : {}) as { nodes?: unknown; seq?: unknown };
  const nodes: CanvasNode[] = [];
  for (const n of Array.isArray(o.nodes) ? o.nodes.slice(0, 300) : []) {
    const x = (n && typeof n === "object" ? n : {}) as Record<string, unknown>;
    const kind = KINDS.find((k) => k === x.kind);
    const id = str(x.id, 200);
    if (!kind || !id || nodes.some((m) => m.id === id)) continue;
    const ref = str(x.ref, 80);
    const job = str(x.job, 80);
    const text = str(x.text, 500);
    nodes.push({ id, kind, x: num(x.x, 0), y: num(x.y, 0), ...(ref ? { ref } : {}), ...(job ? { job } : {}), ...(text !== undefined && kind === "note" ? { text } : {}) });
  }
  const ids = new Set(nodes.map((n) => n.id));
  return { nodes, seq: cleanSeq((Array.isArray(o.seq) ? o.seq : []).map((e) => ({ from: str(e?.from, 200) ?? "", to: str(e?.to, 200) ?? "" })), ids) };
}

/** 一张卡最多一根进线、一根出线，不连自己、不绕圈；后连的覆盖先连的 */
export function cleanSeq(seq: CanvasEdge[], ids: Set<string>): CanvasEdge[] {
  let out: CanvasEdge[] = [];
  for (const e of seq) {
    if (!ids.has(e.from) || !ids.has(e.to) || e.from === e.to) continue;
    out = out.filter((x) => x.from !== e.from && x.to !== e.to);
    // 会绕回自己就不连
    let cur: string | undefined = e.to;
    let loop = false;
    for (let k = 0; cur && k < 400; k++) {
      if (cur === e.from) loop = true;
      cur = out.find((x) => x.from === cur)?.to;
    }
    if (!loop) out.push(e);
  }
  return out;
}

/** 合上现在的视频：新镜头 / 场地 / 家庭补上卡片，删掉的去掉；第一次打开时随手摆开（之后用户随便拖） */
export function mergeCanvas(saved: CanvasState | undefined, inp: CanvasInputs): CanvasState {
  const keep = (n: CanvasNode) =>
    n.kind === "note" ||
    n.kind === "product" ||
    n.kind === "preview" ||
    (n.kind === "shot" && inp.shotIds.includes(n.ref ?? "")) ||
    (n.kind === "version" && (inp.frames[n.ref ?? ""] ?? []).includes(n.job ?? "")) ||
    (n.kind === "family" && inp.familySlots.includes(n.ref ?? "")) ||
    (n.kind === "scene" && inp.sceneIds.includes(n.ref ?? ""));
  const nodes = (saved?.nodes ?? []).filter(keep);
  const has = (id: string) => nodes.some((n) => n.id === id);
  const shotsX = 300;
  const previousCount = saved?.nodes.filter((n) => n.kind === "shot").length ?? 0;
  inp.shotIds.forEach((ref, i) => {
    const id = nodeId("shot", ref);
    // 新镜头放到最右边那张镜头卡后面
    const right = Math.max(shotsX - 250, ...nodes.filter((n) => n.kind === "shot").map((n) => n.x));
    if (!has(id)) nodes.push({ id, kind: "shot", ref, x: saved ? right + 250 : shotsX + i * 250, y: 0 });
  });
  if (!has("product")) nodes.push({ id: "product", kind: "product", x: 0, y: -40 });
  inp.familySlots.forEach((ref, i) => {
    const id = nodeId("family", ref);
    if (!has(id)) nodes.push({ id, kind: "family", ref, x: 0, y: 260 + i * 240 });
  });
  inp.sceneIds.forEach((ref, i) => {
    const id = nodeId("scene", ref);
    if (!has(id)) nodes.push({ id, kind: "scene", ref, x: 0, y: 260 + (inp.familySlots.length + i) * 240 });
  });
  const previewX = shotsX + inp.shotIds.length * 250 + 30;
  const previewIndex = nodes.findIndex((n) => n.id === "preview");
  const preview = nodes[previewIndex];
  if (!preview) nodes.push({ id: "preview", kind: "preview", x: previewX, y: 0 });
  else if (preview.y === 0 && preview.x === shotsX + previousCount * 250 + 30 && previousCount !== inp.shotIds.length) {
    nodes[previewIndex] = { ...preview, x: previewX };
  }
  const ids = new Set(nodes.map((n) => n.id));
  return { nodes, seq: cleanSeq(saved?.seq ?? [], ids) };
}

/** 按连线排出的顺序：从没有进线的卡开始一路往下走；最长的一条在前 */
export function seqChains(st: CanvasState): string[][] {
  const into = new Set(st.seq.map((e) => e.to));
  const starts = [...new Set(st.seq.map((e) => e.from))].filter((id) => !into.has(id));
  const chains = starts.map((s) => {
    const out = [s];
    for (let cur = st.seq.find((e) => e.from === s)?.to; cur && out.length < 400; cur = st.seq.find((e) => e.from === cur)?.to) out.push(cur);
    return out;
  });
  return chains.sort((a, b) => b.length - a.length);
}

type OrderShot = { id: string; hook?: { partOf?: string } | null; endCard?: boolean; frameJobId?: string | null };

/** 按画布连线定导出顺序：开头放最前，正文每镜都要连进来、各一次，Logo 片尾放最后；版本卡要是这一镜正在用的那张 */
export function orderFromChain(chain: string[], nodes: CanvasNode[], shots: OrderShot[], label: (id: string) => string): { hook: string | null; body: string[] } | { error: string } {
  const ids: string[] = [];
  for (const nid of chain) {
    const n = nodes.find((x) => x.id === nid);
    const s = shots.find((x) => x.id === n?.ref);
    if (!n || !s) continue;
    if (n.kind === "version" && n.job !== s.frameJobId) return { error: `${label(s.id)} 连的是没在用的版本：先在版本卡上点「用这一版」，或者改连正在用的那张` };
    if (ids.includes(s.id)) return { error: `${label(s.id)} 连了两次：一镜只能连一次` };
    ids.push(s.id);
  }
  const hooks = ids.filter((id) => shots.find((s) => s.id === id)?.hook);
  if (hooks.length > 1) return { error: "连线里有两个开头：只留一个，放在最前面" };
  if (hooks.length && ids[0] !== hooks[0]) return { error: "开头要放在最前面" };
  if (!hooks.length && shots.some((s) => s.hook && !s.hook.partOf)) return { error: "先把一个开头连在最前面" };
  const body = ids.filter((id) => !hooks.includes(id));
  const miss = shots.filter((s) => !s.hook && !body.includes(s.id));
  if (miss.length) return { error: `还有镜头没连进来：${miss.map((s) => label(s.id)).join("、")}` };
  const end = shots.find((s) => s.endCard);
  if (end && body[body.length - 1] !== end.id) return { error: "Logo 片尾要连在最后" };
  return { hook: hooks[0] ?? null, body };
}
