// 大脑挪机位后的程序校验（免费，本机算）：机位在房间里、不穿家具、离产品够远、产品完整在 9:16 画面里
import type { SetLayout } from "@/lib/production-repo";
import type { P3 } from "@/lib/figures";
import type { SceneItem } from "@/lib/shorts-scenes";
import { isStructure, itemAt, itemLabel, wallBetween } from "@/lib/stage-rules";

export type Cam = Pick<SetLayout, "camPos" | "lookAt" | "lens">;
export const LENSES = [18, 24, 28, 35, 50, 85];
const r2 = (n: number) => Math.round(n * 100) / 100;

/** 点投到竖屏 9:16 画面：x、y 在 [-1, 1] 里就在画面内（中心 0，y 向上）；在相机后面返回 null */
export function project(c: Cam, p: P3): [number, number] | null {
  const f = [c.lookAt[0] - c.camPos[0], c.lookAt[1] - c.camPos[1], c.lookAt[2] - c.camPos[2]];
  const fl = Math.hypot(f[0], f[1], f[2]) || 1;
  const F = f.map((x) => x / fl);
  const rl = Math.hypot(F[1], F[0]) || 1;
  const R = [F[1] / rl, -F[0] / rl, 0];
  const U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]];
  const v = [p[0] - c.camPos[0], p[1] - c.camPos[1], p[2] - c.camPos[2]];
  const d = v[0] * F[0] + v[1] * F[1] + v[2] * F[2];
  if (d < 0.05) return null;
  const x = (v[0] * R[0] + v[1] * R[1]) / d / (18 / c.lens);
  const y = (v[0] * U[0] + v[1] * U[1] + v[2] * U[2]) / d / (32 / c.lens);
  return [x, y];
}

const inFrame = (c: Cam, pts: P3[], m = 0.95) =>
  pts.every((p) => {
    const q = project(c, p);
    return q !== null && Math.abs(q[0]) <= m && Math.abs(q[1]) <= m;
  });

export interface CamScene {
  bike?: [number, number];
  bikeYaw: number;
  /** 产品长、高（米） */
  len: number;
  h: number;
  items: SceneItem[];
  people: { id?: string; name: string; x: number; y: number; h: number; face?: boolean; adult?: boolean }[];
  /** 分镜写的是特写 / 近景：只拍手和产品，不该拍到整个人 */
  close?: boolean;
}

/** 产品外框的 8 个角（车头沿 [-sin, cos]，宽按长的 0.45 估） */
export function productPts(s: CamScene): P3[] {
  if (!s.bike) return [];
  const a = (s.bikeYaw * Math.PI) / 180;
  const b = [-Math.sin(a), Math.cos(a)];
  const side = [b[1], -b[0]];
  const L = s.len / 2;
  const W = (s.len * 0.45) / 2;
  const out: P3[] = [];
  for (const u of [-L, L]) for (const w of [-W, W]) for (const z of [0.02, s.h]) out.push([s.bike[0] + b[0] * u + side[0] * w, s.bike[1] + b[1] * u + side[1] * w, z]);
  return out;
}

/**
 * 校验大脑给的机位：能自动修的（墙外挪回屋里、离太近往后拉、产品出画往后拉）直接修好写进 fixes；
 * 修不好的写进 errors，cam = null 表示不采用这个机位。
 */
export function checkCam(raw: Cam, s: CamScene): { cam: Cam | null; fixes: string[]; errors: string[] } {
  const fixes: string[] = [];
  const errors: string[] = [];
  const lens = LENSES.reduce((a, b) => (Math.abs(b - raw.lens) < Math.abs(a - raw.lens) ? b : a), 28);
  if (lens !== raw.lens) fixes.push(`焦段 ${raw.lens}mm 改成最接近的 ${lens}mm`);
  const z = Math.max(0.2, Math.min(2.2, raw.camPos[2]));
  if (z !== raw.camPos[2]) fixes.push(`机位高度 ${r2(raw.camPos[2])} 米超出范围，改成 ${r2(z)} 米`);
  let c: Cam = { lens, camPos: [raw.camPos[0], raw.camPos[1], z], lookAt: [raw.lookAt[0], raw.lookAt[1], Math.max(0, Math.min(2, raw.lookAt[2]))] };
  const blockedAt = () => wallBetween([c.camPos[0], c.camPos[1]], z, s.items) || itemAt([c.camPos[0], c.camPos[1]], z, s.items);
  const wall = wallBetween([c.camPos[0], c.camPos[1]], z, s.items);
  if (wall) {
    c = { ...c, camPos: [wall.inside[0], wall.inside[1], z] };
    fixes.push("机位在墙外，挪回屋里");
  }
  const [bx, by] = s.bike ?? [c.lookAt[0], c.lookAt[1]];
  const away = () => {
    const dx = c.camPos[0] - bx;
    const dy = c.camPos[1] - by;
    const n = Math.hypot(dx, dy);
    return n > 1e-6 ? ([dx / n, dy / n, n] as const) : ([0, -1, 0] as const);
  };
  const back = (m: number) => {
    const [ux, uy] = away();
    c = { ...c, camPos: [r2(c.camPos[0] + ux * m), r2(c.camPos[1] + uy * m), z] };
  };
  if (s.bike && away()[2] < 0.6) {
    back(0.6 - away()[2]);
    fixes.push("机位离产品不到 0.6 米，往后拉到 0.6 米");
  }
  const pts = productPts(s);
  if (pts.length && !inFrame(c, pts)) {
    let moved = 0;
    while (moved < 2 && !inFrame(c, pts) && !blockedAt()) {
      back(0.1);
      moved += 0.1;
    }
    if (inFrame(c, pts) && !blockedAt()) fixes.push(`产品会被画面裁掉，往后拉了 ${r2(moved)} 米`);
    else errors.push("这个机位拍不全产品（往后拉也拍不全，或会撞墙 / 家具），机位没改");
  }
  const hit = itemAt([c.camPos[0], c.camPos[1]], z, s.items);
  if (hit && !errors.length) errors.push("机位会穿进家具，机位没改");
  if (errors.length) return { cam: null, fixes, errors };
  for (const p of s.people)
    if (!inFrame(c, [[p.x, p.y, Math.max(0.3, p.h * 0.85)]], 1)) fixes.push(`${p.name} 的头在画面外，看一下是不是故意的（真实广告里大人常只露手和半边身子）`);
  return { cam: { ...c, lookAt: [r2(c.lookAt[0]), r2(c.lookAt[1]), r2(c.lookAt[2])] }, fixes, errors };
}

/** 3D 页实时检查当前机位：每条问题带一句写好的要求，点「让大脑修好」直接交给大脑 */
export function camProblems(c: Cam, s: CamScene): { msg: string; ask: string; small?: boolean; near?: string; heads?: boolean; crowd?: boolean }[] {
  const out: { msg: string; ask: string; small?: boolean; near?: string; heads?: boolean; crowd?: boolean }[] = [];
  const keep = "人和产品的位置保持原样";
  const z = c.camPos[2];
  if (wallBetween([c.camPos[0], c.camPos[1]], z, s.items)) out.push({ msg: "机位在墙外", ask: `机位在墙外：把机位挪回屋里，拍全产品；${keep}` });
  else if (itemAt([c.camPos[0], c.camPos[1]], z, s.items)) out.push({ msg: "机位穿进了家具", ask: `机位穿进了家具：把机位挪到空地上，拍全产品；${keep}` });
  if (!s.bike) return out;
  const dist = Math.hypot(c.camPos[0] - s.bike[0], c.camPos[1] - s.bike[1]);
  if (dist < 0.6) out.push({ msg: `机位离产品只有 ${r2(dist)} 米，太近`, ask: `机位离产品太近：往后拉到至少 0.6 米，拍全产品；${keep}` });
  const pts = productPts(s);
  // 特写本来就只拍产品的一部分：产品中心在画面里就不算裁掉
  const mid: [number, number, number] = [0, 1, 2].map((k) => pts.reduce((a, p) => a + p[k], 0) / (pts.length || 1)) as [number, number, number];
  if (!inFrame(c, pts, 1) && !(s.close && inFrame(c, [mid], 1))) out.push({ msg: "产品被画面裁掉了", ask: `产品被画面裁掉了：镜头拉远或换个角度，让整个产品完整入画；${keep}` });
  else if ((productSpan(c, s) ?? 1) < smallOf(s)) out.push({ msg: "产品在画面里太小", ask: `产品在画面里太小：镜头拉近一点或换焦段，让产品更大，但要完整入画；${keep}`, small: true });
  else if (s.close && s.people.some((p) => inFrame(c, [[p.x, p.y, Math.max(0.3, p.h * 0.85)]], 1)) && (productSpan(c, s) ?? 1) < CLOSE)
    out.push({ msg: "特写拍到了整个人", ask: `这一镜是特写：镜头推近，只拍手和产品，人只露手或半边身子，产品完整入画；${keep}`, small: true });
  // 动作要看脸（笑、鼓掌），人在画面里头却被裁掉：出图会把头补全，和 3D 对不上
  const cut = s.close ? [] : s.people.filter((p) => p.face && [0.1, 0.5].some((k) => inFrame(c, [[p.x, p.y, p.h * k]], 1.1)) && !inFrame(c, [[p.x, p.y, p.h * 0.92]], 1));
  if (cut.length) {
    const who = cut.map((p) => p.name).join("、");
    out.push({ msg: `${who} 的头被画面裁掉了，可这一镜要看到表情`, ask: `${who} 的头被裁掉了：镜头往后拉或换短一点的焦段，把头拍进来，产品完整入画；${keep}`, heads: true });
  }
  // 身子一半在画面外（不是特写）：出图会把人补全或乱裁
  const half = s.close ? [] : s.people.filter((p) => !cut.includes(p) && halfCut(c, p));
  if (half.length) {
    const who = half.map((p) => p.name).join("、");
    out.push({ msg: `${who} 的身子被画面边缘切掉了一半`, ask: `${who} 半个身子在画面外：镜头往后拉或换短一点的焦段，把人整个拍进来，产品完整入画；${keep}`, heads: true });
  }
  const crowd = s.people.filter((p) => crowds(c, s, p));
  if (crowd.length) {
    const who = crowd.map((p) => p.name).join("、");
    out.push({ msg: `从镜头看 ${who} 和车叠在一起，像大人骑童车`, ask: `从镜头看 ${who} 和车叠在一起：机位绕车转一点，让人和车在画面里分开，产品完整入画；${keep}`, crowd: true });
  }
  const [bx, by] = s.bike;
  const sx = bx - c.camPos[0];
  const sy = by - c.camPos[1];
  const sl = Math.hypot(sx, sy) || 1;
  for (const p of s.people) {
    // 人离镜头比产品近得多、又在画面里：在最前面显得很大（只露半个头 / 一只大手），盖住画面
    const d = Math.hypot(p.x - c.camPos[0], p.y - c.camPos[1]);
    const seen = [0.1, p.h * 0.5, p.h * 0.85].some((z) => {
      const q = project(c, [p.x, p.y, z]);
      return q !== null && Math.abs(q[0]) <= 1.1 && Math.abs(q[1]) <= 1.1;
    });
    const t = ((p.x - c.camPos[0]) * sx + (p.y - c.camPos[1]) * sy) / (sl * sl);
    const off = Math.abs((p.x - c.camPos[0]) * sy - (p.y - c.camPos[1]) * sx) / sl;
    // 挡在中间的人也在镜头这一侧：同样自动挪到产品旁边或后面
    if (t > 0.05 && t < 0.8 && off < 0.25)
      out.push({ msg: `${p.name} 挡在镜头和产品中间`, ask: `${p.name} 挡住了产品：挪一下 ${p.name} 的站位或换个机位，让产品完整露出来；产品保持原样`, near: p.id ?? p.name });
    else if (d < Math.min(1.2, 0.7 * sl) && seen)
      out.push({ msg: `${p.name} 离镜头太近，在画面前面显得很大`, ask: `${p.name} 离镜头太近：把 ${p.name} 挪到产品旁边或后面；产品和机位保持原样`, near: p.id ?? p.name });
  }
  for (const i of blockers(c, s)) {
    const name = itemLabel(i, s.items);
    out.push({ msg: `${name}离镜头太近，挡在画面最前面`, ask: `${name}挡在镜头前面：换个角度或把机位挪开，让${name}不在画面最前面；产品保持原样` });
  }
  return out;
}

/** 地上的道具（玩具、礼物盒）离镜头比产品近得多、又在画面里：挡在最前面 */
const itemPts = (i: SceneItem): P3[] => [[i.x, i.y, i.z + i.h / 2], ...[i.z, i.z + i.h].flatMap((z) => [-1, 1].flatMap((u) => [-1, 1].map((v): P3 => [i.x + (u * i.w) / 2, i.y + (v * i.d) / 2, z])))];
/** 一组点在画面里占的框（只算在相机前面的点），一个都看不见返回 null */
function box(c: Cam, pts: P3[], m = 1.05): [number, number, number, number] | null {
  const q = pts.map((p) => project(c, p)).filter((v): v is [number, number] => v !== null);
  if (!q.length || !q.some((v) => Math.abs(v[0]) <= m && Math.abs(v[1]) <= m)) return null;
  return [Math.min(...q.map((v) => v[0])), Math.max(...q.map((v) => v[0])), Math.min(...q.map((v) => v[1])), Math.max(...q.map((v) => v[1]))];
}
const overlaps = (a: [number, number, number, number], b: [number, number, number, number]) => a[0] < b[1] && b[0] < a[1] && a[2] < b[3] && b[2] < a[3];

/** 挡镜头的地上道具：离镜头很近、看得见；或者在画面里挡在产品、人前面 */
function blockers(c: Cam, s: CamScene): SceneItem[] {
  if (!s.bike) return [];
  const dist = (x: number, y: number) => Math.hypot(x - c.camPos[0], y - c.camPos[1]);
  const sl = dist(s.bike[0], s.bike[1]) || 1;
  const targets = [
    { d: sl, b: box(c, productPts(s)) },
    ...s.people.map((p) => {
      const d = dist(p.x, p.y) || 1;
      const side = [-(p.y - c.camPos[1]) / d, (p.x - c.camPos[0]) / d];
      return { d, b: box(c, [-0.22, 0.22].flatMap((k) => [0.05, p.h].map((z): P3 => [p.x + side[0] * k, p.y + side[1] * k, z]))) };
    }),
  ];
  return s.items.filter((i) => {
    if (isStructure(i) || i.h <= 0.06 || i.z > 1.2) return false;
    const ib = box(c, itemPts(i));
    if (!ib) return false;
    const d = dist(i.x, i.y);
    // 在人和产品前面挡着，或者紧贴在人和产品后面、画面里叠在一起，都算碍事
    return d < 0.7 * sl || targets.some((t) => t.b && d < t.d + 0.6 && overlaps(ib, t.b));
  });
}

/** 道具挡在镜头最前面：机位不动，把道具往旁边挪到画面外（不出墙、不碰产品和人）；挪不开返回 null */
export function moveProps(c: Cam, s: CamScene): { moves: { id: string; x: number; y: number }[]; note: string } | null {
  const hits = blockers(c, s);
  if (!hits.length || !s.bike) return null;
  const fl = Math.hypot(c.lookAt[0] - c.camPos[0], c.lookAt[1] - c.camPos[1]) || 1;
  const side = [(c.lookAt[1] - c.camPos[1]) / fl, -(c.lookAt[0] - c.camPos[0]) / fl];
  let items = s.items;
  const moves: { id: string; x: number; y: number }[] = [];
  const free = (p: [number, number], i: SceneItem) =>
    Math.hypot(p[0] - s.bike![0], p[1] - s.bike![1]) >= s.len / 2 + Math.max(i.w, i.d) / 2 + 0.3 && s.people.every((q) => Math.hypot(p[0] - q.x, p[1] - q.y) >= 0.5);
  for (const i of hits) {
    const lat = (i.x - c.camPos[0]) * side[0] + (i.y - c.camPos[1]) * side[1];
    let next: SceneItem[] | null = null;
    // 先在房间里找离原地最近、完全出画面的空地
    for (let r = 0.3; r <= 4 && !next; r = r2(r + 0.1))
      for (let k = 0; k < 24 && !next; k++) {
        const p: [number, number] = [r2(i.x + r * Math.cos((k * Math.PI) / 12)), r2(i.y + r * Math.sin((k * Math.PI) / 12))];
        const cand = items.map((x) => (x.id === i.id ? { ...x, x: p[0], y: p[1] } : x));
        if (wallBetween(p, 0.1, cand) || itemAt(p, 0.1, items.filter((x) => x.id !== i.id && !isStructure(x)))) continue;
        if (free(p, i) && Math.hypot(p[0] - c.camPos[0], p[1] - c.camPos[1]) >= 0.8 && !box(c, itemPts(cand.find((x) => x.id === i.id)!))) next = cand;
      }
    // 房间太小找不到：往旁边挪到不挡就行
    for (let pass = 1; pass < 2 && !next; pass++)
    for (const sg of lat >= 0 ? [1, -1] : [-1, 1]) {
      for (let k = 0.3; k <= 3 && !next; k = r2(k + 0.1)) {
        const p: [number, number] = [r2(i.x + side[0] * k * sg), r2(i.y + side[1] * k * sg)];
        const cand = items.map((x) => (x.id === i.id ? { ...x, x: p[0], y: p[1] } : x));
        if (wallBetween(p, 0.1, cand)) break;
        if (free(p, i) && !blockers(c, { ...s, items: cand }).some((b) => b.id === i.id)) next = cand;
      }
      if (next) break;
    }
    if (!next) return null;
    items = next;
    const m = items.find((x) => x.id === i.id)!;
    moves.push({ id: i.id, x: m.x, y: m.y });
  }
  return { moves, note: `${[...new Set(hits.map((i) => itemLabel(i, s.items)))].join("、")}挡在镜头前面，已挪到画面外（机位不动）` };
}

/** 产品在竖屏里占多大（竖向 0–2 = 全高；横向按 9:16 折算），在相机后面返回 null */
export function productSpan(c: Cam, s: CamScene): number | null {
  const q = productPts(s).map((p) => project(c, p));
  if (!q.length || q.some((v) => !v)) return null;
  const xs = q.map((v) => (v as [number, number])[0]);
  const ys = q.map((v) => (v as [number, number])[1]);
  return Math.max(Math.max(...ys) - Math.min(...ys), (Math.max(...xs) - Math.min(...xs)) * (9 / 16));
}
const SMALL = 0.5;
/** 画面里有人的正文镜头：像家长站着随手拍，产品占画面高度约 15% 就够，不为放大产品把人推到镜头跟前 */
const SMALL_PEOPLE = 0.3;
const smallOf = (s: CamScene) => (!s.close && s.people.length ? SMALL_PEOPLE : SMALL);
/** 特写时产品至少占这么大 */
const CLOSE = 0.85;

/** 产品太小：免费自动修。看向产品中心，机位朝产品推近（高度不变、不近于 0.6 米、不穿墙穿家具），还不够再换长焦；做不到返回 null。
 * 不是特写时，原来画面里看得到的人（身子和头）放大后也不许裁出画面：对准产品裁人就改对准产品和人中间 */
export function fitProduct(c0: Cam, s: CamScene, target = 0.6): { cam: Cam; note: string } | null {
  if (!s.bike) return null;
  if (s.close) target = Math.max(target, 0.9);
  else if (s.people.length) target = Math.min(target, 0.36);
  const kept: P3[] = s.close
    ? []
    : s.people.flatMap((p) => ([[p.x, p.y, p.h * 0.5], [p.x, p.y, p.h * 0.85]] as P3[]).filter((q) => inFrame(c0, [q], 1)));
  const look: P3 = [s.bike[0], s.bike[1], r2(Math.min(s.h / 2, 0.5))];
  const r = fitToward(c0, s, target, look, kept, "镜头对准产品中心");
  if (r || !kept.length) return r;
  const all = [look, ...kept];
  const mid = [0, 1, 2].map((k) => r2(all.reduce((t, p) => t + p[k], 0) / all.length)) as P3;
  return fitToward(c0, s, target, mid, kept, "镜头对准产品和人中间");
}

function fitToward(c0: Cam, s: CamScene, target: number, look: P3, kept: P3[], aim: string): { cam: Cam; note: string } | null {
  const bike = s.bike!;
  const pts = productPts(s);
  const z = c0.camPos[2];
  let c: Cam = { ...c0, lookAt: look };
  const ok = (x: Cam) => inFrame(x, pts) && inFrame(x, kept, 1) && !wallBetween([x.camPos[0], x.camPos[1]], z, s.items) && !itemAt([x.camPos[0], x.camPos[1]], z, s.items);
  const span = (x: Cam) => productSpan(x, s) ?? 0;
  let moved = 0;
  for (;;) {
    const dx = bike[0] - c.camPos[0];
    const dy = bike[1] - c.camPos[1];
    const d = Math.hypot(dx, dy);
    // 俯角不超过 30°：站着拿手机贴近产品会变成从头顶往下拍，剩下的放大交给焦段
    if (span(c) >= target || d - 0.05 < 0.6 || (z - look[2]) / (d - 0.05) > Math.tan(Math.PI / 6)) break;
    const n: Cam = { ...c, camPos: [r2(c.camPos[0] + (dx / d) * 0.05), r2(c.camPos[1] + (dy / d) * 0.05), z] };
    if (!ok(n)) break;
    c = n;
    moved += 0.05;
  }
  const lens0 = c.lens;
  for (const L of LENSES.filter((x) => x > c.lens)) {
    if (span(c) >= target) break;
    const n = { ...c, lens: L };
    if (!ok(n)) break;
    c = n;
  }
  if (!ok(c) || span(c) < smallOf(s)) return null;
  const note = [moved > 0 && `机位往产品推近 ${r2(moved)} 米`, c.lens !== lens0 && `焦段换成 ${c.lens}mm`].filter(Boolean).join("，") || aim;
  return { cam: c, note };
}

const PROP = "挡在画面最前面";
/** 道具挡在镜头最前面：机位绕产品转一点角度避开（高度、焦段不变；不出墙、不穿家具、不裁产品） */
export function dodgeProps(c0: Cam, s: CamScene): { cam: Cam; note: string } | null {
  if (!camProblems(c0, s).some((p) => p.msg.includes(PROP))) return null;
  const [cx, cy] = [c0.lookAt[0], c0.lookAt[1]];
  const dx = c0.camPos[0] - cx;
  const dy = c0.camPos[1] - cy;
  for (const deg of [15, -15, 30, -30, 45, -45, 60, -60, 90, -90]) {
    const a = (deg * Math.PI) / 180;
    const cam: Cam = { ...c0, camPos: [r2(cx + dx * Math.cos(a) - dy * Math.sin(a)), r2(cy + dx * Math.sin(a) + dy * Math.cos(a)), c0.camPos[2]] };
    if (!camProblems(cam, s).some((p) => p.msg.includes(PROP) || /墙外|穿进|裁掉/.test(p.msg))) return { cam, note: `机位绕产品转 ${Math.abs(deg)}°，避开挡镜头的道具` };
  }
  return null;
}

/** 身子中间在画面边上（一半在外面） */
const halfCut = (c: Cam, p: CamScene["people"][number]) => {
  const q = project(c, [p.x, p.y, p.h * 0.5]);
  return q !== null && Math.abs(q[1]) <= 1 && Math.abs(q[0]) > 0.8 && Math.abs(q[0]) < 1.2;
};
/** 从机位看大人和车横向错开不到 0.4 米：蹲着就像骑在童车上 */
const crowds = (c: Cam, s: CamScene, p: CamScene["people"][number]) => {
  if (!p.adult || !s.bike) return false;
  const [bx, by] = s.bike;
  if (Math.hypot(p.x - bx, p.y - by) > 0.9) return false;
  const v = [bx - c.camPos[0], by - c.camPos[1]];
  const w = [p.x - c.camPos[0], p.y - c.camPos[1]];
  return Math.abs(v[0] * w[1] - v[1] * w[0]) / (Math.hypot(v[0], v[1]) || 1) < 0.4;
};

/** 从镜头看大人和车叠在一起：机位绕车转，转到人和车分开、产品和人都在画面里 */
export function unstackCam(c0: Cam, s: CamScene): { cam: Cam; note: string } | null {
  if (!s.bike) return null;
  const [cx, cy] = s.bike;
  const dx = c0.camPos[0] - cx;
  const dy = c0.camPos[1] - cy;
  for (const deg of [15, -15, 25, -25, 35, -35, 45, -45, 60, -60]) {
    const a = (deg * Math.PI) / 180;
    const cam: Cam = { ...c0, camPos: [r2(cx + dx * Math.cos(a) - dy * Math.sin(a)), r2(cy + dx * Math.sin(a) + dy * Math.cos(a)), c0.camPos[2]] };
    if (!camProblems(cam, s).some((p) => p.crowd || p.heads || /墙外|穿进|裁掉|挡在画面最前面/.test(p.msg))) return { cam, note: `机位绕车转 ${Math.abs(deg)}°，从镜头看人和车分开了，不再像大人骑童车` };
  }
  return null;
}

/** 要看脸的人头被裁掉：先换短焦段，不够再沿原方向往后退，镜头对准产品和人中间；产品要完整入画 */
export function fitHeads(c0: Cam, s: CamScene): { cam: Cam; note: string } | null {
  if (!s.bike) return null;
  const who = s.people.filter((p) => p.face || halfCut(c0, p));
  const heads = who.map((p): P3 => [p.x, p.y, p.h * 0.92]);
  if (!heads.length) return null;
  // 半个身子在外面的人：身子中间要进到画面里面一些
  const bodies = who.filter((p) => halfCut(c0, p)).map((p): P3 => [p.x, p.y, p.h * 0.5]);
  const pts = productPts(s);
  const z = c0.camPos[2];
  const [bx, by] = s.bike;
  const dx = c0.camPos[0] - bx;
  const dy = c0.camPos[1] - by;
  const d = Math.hypot(dx, dy) || 1;
  const all: P3[] = [[bx, by, Math.min(s.h / 2, 0.5)], ...who.map((p): P3 => [p.x, p.y, p.h * 0.6])];
  const mid = [0, 1, 2].map((k) => r2(all.reduce((t, p) => t + p[k], 0) / all.length)) as P3;
  const ok = (x: Cam) => inFrame(x, pts) && inFrame(x, heads) && inFrame(x, bodies, 0.7) && !wallBetween([x.camPos[0], x.camPos[1]], z, s.items) && !itemAt([x.camPos[0], x.camPos[1]], z, s.items);
  for (let back = 0; back <= 2.5; back = r2(back + 0.1))
    for (const look of [c0.lookAt, mid])
      for (const L of [c0.lens, ...LENSES.filter((x) => x < c0.lens).reverse()]) {
        const c: Cam = { camPos: [r2(c0.camPos[0] + (dx / d) * back), r2(c0.camPos[1] + (dy / d) * back), z], lookAt: look, lens: L };
        if (!ok(c)) continue;
        const note = [back > 0 && `机位往后退 ${back} 米`, L !== c0.lens && `焦段换成 ${L}mm`, look !== c0.lookAt && "镜头对准产品和人中间"].filter(Boolean).join("，");
        return { cam: c, note: `${note}，把 ${who.map((p) => p.name).join("、")} ${bodies.length ? "整个人" : "的头"}拍进来` };
      }
  return null;
}
