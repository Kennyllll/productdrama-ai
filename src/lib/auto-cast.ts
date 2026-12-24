// 正文镜头还没在 3D 里摆过：按分镜文字里点到名字的家庭成员自动放人偶。骑车的小孩骑上去，其他人站在产品两边、略靠后，不挡镜头
import { isCarry, type FigureKind, type FigureSpec, type PoseTargets } from "@/lib/figures";
import type { SetLayout } from "@/lib/production-repo";

export interface CastMember {
  id: string;
  name: string;
  kind: FigureKind;
  h?: number;
}

const RIDE = /骑|滑行|坐(在|进|上|到)(车|座|三轮|平衡|去|里)|一坐进去|放进.{0,10}座椅|ride|riding|scoot/i;
const r2 = (x: number) => Math.round(x * 100) / 100;

/** len = 产品长度（米）：人站在车身外面，不和车、不和彼此重叠 */
/** 分镜里这个人自己的那段话：从他的名字到下一个别人的名字（「Kai跑向车，双手抓住车把，妈妈Aiko…」→ Kai 抓车把） */
const LEAD = /^(?:然后|接着|随后|于是|最后|这时|此时|同时|再|又|也|还)\s*/;
const ROLE_HEAD = /^(?:爸爸|妈妈|奶奶|爷爷|外婆|外公|姥姥|姥爷|哥哥|姐姐|弟弟|妹妹|儿子|女儿|宝宝|孩子|小孩|dad|mom|grandma|grandpa)\s*/i;
const GROUP = /^(?:一家三口|一家四口|两人|两个人|三人|三个人|他们|她们|大家|全家|一家人|俩)/;
const THING = /^(?:三轮车|平衡车|自行车|滑板车|学步车|车子|车|产品|镜头|画面|背景|阳光|特写|近景|中景|全景)/;

/** 分镜里这个人自己做的事：按逗号句号拆成小句，句首是谁就算谁的（没写主语的小句接着算上一个人） */
export function ownText(text: string, name: string, members: { name: string }[]): string {
  const me = name.trim().toLowerCase();
  if (!me) return "";
  const names = members.map((o) => o.name.trim().toLowerCase()).filter(Boolean).sort((a, b) => b.length - a.length);
  let subj: string[] = [];
  const out: string[] = [];
  for (const raw of text.split(/[，,。；;：:！!？?\n]/)) {
    const c = raw.trim();
    if (!c) continue;
    let k = (LEAD.exec(c)?.[0].length) ?? 0;
    const lead: string[] = [];
    let roleOnly = false;
    for (;;) {
      const r = ROLE_HEAD.exec(c.slice(k))?.[0].length ?? 0;
      k += r;
      const n = names.find((x) => c.toLowerCase().startsWith(x, k));
      if (!n) {
        roleOnly = r > 0 && !lead.length;
        break;
      }
      lead.push(n);
      k += n.length;
      const sep = /^\s*(?:和|与|跟|、|还有|以及)?\s*/.exec(c.slice(k))?.[0] ?? "";
      if (!sep.trim() && names.some((x) => c.toLowerCase().startsWith(x, k + sep.length))) break;
      if (!sep.trim()) break;
      k += sep.length;
    }
    // 前面还没有主语、句首也不是人名（「暖灯下 Emily 坐在地毯边」）：小句里只出现一个家人，就算他的
    const inside = lead.length || roleOnly || subj.length ? [] : names.filter((x) => c.toLowerCase().includes(x));
    if (inside.length === 1) {
      subj = inside;
      if (inside[0] === me) out.push(c.slice(c.toLowerCase().indexOf(me) + me.length).trim());
      continue;
    }
    if (lead.length) subj = lead;
    else if (roleOnly || THING.test(c.slice(k))) {
      // 只写「爸爸」没写名字、或者说的是车 / 镜头：认不出是谁，不算任何人的
      subj = [];
      continue;
    } else if (GROUP.test(c.slice(k)) ? subj.length < 2 : !subj.length) continue;
    if (subj.includes(me)) out.push((lead.length ? c.slice(k) : c).trim());
  }
  return out.filter(Boolean).join("，");
}

const KID_ON = /脚踏|踩上|蹬/;

/** 场地里能坐的家具（沙发、椅子、长椅）：分镜写「坐在沙发上」的人坐到上面，不坐地上 */
export interface Seat { x: number; y: number; yaw: number }
const SEAT_TYPES = new Set(["sofa", "armchair", "chair", "bench"]);
export const seatsOf = (items: { type: string; x: number; y: number; yaw?: number }[] = []): Seat[] => items.filter((i) => SEAT_TYPES.has(i.type)).map((i) => ({ x: i.x, y: i.y, yaw: i.yaw ?? 0 }));
const SEATED: PoseTargets = { hip: [0, 0.45, -0.05], lean: 0.1, handL: [0.2, 0.5, 0.2], handR: [-0.2, 0.5, 0.2], footL: [0.15, 0.08, 0.45], footR: [-0.15, 0.08, 0.45] };

export function castLayout(l: SetLayout, text: string, members: CastMember[], len = 0.8, seats: Seat[] = [], others: { name: string }[] = []): SetLayout {
  if (l.figures?.length) return l;
  const low = text.toLowerCase();
  const named = members.filter((m) => m.name.trim() && low.includes(m.name.trim().toLowerCase())).slice(0, 4);
  if (!named.length) return l;
  const allNames = [...members, ...others];
  const [bx, by] = l.bike ?? [0, 0];
  const n = Math.hypot(l.camPos[0] - bx, l.camPos[1] - by);
  const [ux, uy] = n > 1e-6 ? [(l.camPos[0] - bx) / n, (l.camPos[1] - by) / n] : [0, -1];
  const yr = ((l.bikeYaw ?? 0) * Math.PI) / 180;
  const head = [-Math.sin(yr), Math.cos(yr)];
  const halfL = Math.max(0.2, len / 2);
  const halfW = Math.max(0.2, len * 0.28);
  // 孩子自己的那段写了踩脚踏 / 蹬：是坐在车上做的（站在车旁够不着脚踏；只抓车把可以站着扶）
  const rider = named.find((m) => m.kind === "child" && (RIDE.test(ownText(text, m.name, allNames)) || KID_ON.test(ownText(text, m.name, allNames))));
  // 站位：摄影机方向转 ±100°、±140°（在车两侧、略靠后），不站在摄影机和车之间
  const slots = [100, -100, 140, -140];
  let k = 0;
  const figures: FigureSpec[] = named.map((m, i) => {
    const id = `a${i + 1}`;
    const who = { memberId: m.id, ...(m.h ? { h: m.h } : {}) };
    if (m === rider) return { id, kind: m.kind, pose: "ride", onProduct: true, dx: 0, dy: 0, yaw: 0, ...who };
    const near = (re: string) => new RegExp(re, "i").test(ownText(text, m.name, allNames));
    if (seats.length && near("坐(?:在)?(?:沙发|椅子|长椅|单人沙发)")) {
      const st = seats.reduce((a, b) => (Math.hypot(a.x - bx, a.y - by) <= Math.hypot(b.x - bx, b.y - by) ? a : b));
      const sy = (st.yaw * Math.PI) / 180;
      const f = [Math.sin(sy), -Math.cos(sy)];
      return { id, kind: m.kind, pose: "sit", onProduct: false, dx: r2(st.x - bx + f[0] * 0.15), dy: r2(st.y - by + f[1] * 0.15), yaw: Math.round((Math.atan2(f[0], f[1]) * 180) / Math.PI), custom: SEATED, ...who };
    }
    // 指着 → 指向；扶 / 推着 / 握 → 双手扶；蹲 / 写了谁的手 → 蹲下（手够得着低处）
    const pose = near("蹲") ? "crouch" : near("指") ? "point" : near("扶|推|握|抓") ? "hold" : near("坐在(?!车|平衡车|座)|坐着") ? "sit" : near("蹲|的手|弯腰") ? "crouch" : "stand";
    const t = (slots[k] * Math.PI) / 180;
    const w = [ux * Math.cos(t) - uy * Math.sin(t), ux * Math.sin(t) + uy * Math.cos(t)];
    const along = w[0] * head[0] + w[1] * head[1];
    const lat = w[0] * head[1] - w[1] * head[0];
    // 车身外缘（椭圆）+ 人的身位：蹲着膝盖往前伸约 0.4 米
    const edge = 1 / Math.hypot(along / halfL, lat / halfW);
    const d = edge + ({ crouch: 0.6, point: 0.3, hold: 0.25, sit: 0.9 }[pose as string] ?? 0.4) + (m.kind === "adult" ? 0.05 : 0) + 0.15 * Math.floor(k / 2);
    k++;
    const dx = r2(w[0] * d);
    const dy = r2(w[1] * d);
    return { id, kind: m.kind, pose, onProduct: false, dx, dy, yaw: Math.round((Math.atan2(-dx, -dy) * 180) / Math.PI), ...who };
  });
  return { ...l, figures, figure: true, source: `${l.source ?? "自动摆位"}，按分镜文字放了 ${figures.length} 个人` };
}

/** 人偶中心离产品外缘至少多远（米）：蹲膝盖往前伸，坐地上腿伸直约 0.8 米；扶 / 伸手 / 指要贴近产品 */
const MARGIN: Partial<Record<string, number>> = { crouch: 0.55, sit: 0.85, hold: 0.25, reach: 0.25, point: 0.3 };
const GAP = 0.45;

/** 人撞进产品里、两个人叠在一起：沿原方向挪到产品外、彼此分开（骑着 / 拿着产品的人不动） */
export function clearOfProduct(figs: FigureSpec[], bikeYaw = 0, len = 0.8, touching?: (figure: FigureSpec) => boolean): { figures: FigureSpec[]; moved: string[] } {
  const yr = (bikeYaw * Math.PI) / 180;
  const head = [-Math.sin(yr), Math.cos(yr)];
  const halfL = Math.max(0.2, len / 2);
  const halfW = Math.max(0.2, len * 0.28);
  const out = figs.map((f) => ({ ...f }));
  // 骑着 / 拿着 / 手按在车把上扶车的人不挪
  const free = (f: FigureSpec) => !f.onProduct && !isCarry(f.pose) && !(f.pose === "hold" && f.custom?.handL) && !touching?.(f);
  const dir = (f: FigureSpec): [number, number] => {
    const d = Math.hypot(f.dx, f.dy);
    return d > 0.05 ? [f.dx / d, f.dy / d] : [head[1], -head[0]];
  };
  const need = (f: FigureSpec) => {
    const [wx, wy] = dir(f);
    const edge = 1 / Math.hypot((wx * head[0] + wy * head[1]) / halfL, (wx * head[1] - wy * head[0]) / halfW);
    return edge + (MARGIN[f.pose] ?? 0.35) - (f.kind === "child" ? 0.05 : 0);
  };
  const moved = new Set<string>();
  for (let it = 0; it < 6; it++) {
    let changed = false;
    for (const f of out) {
      if (!free(f)) continue;
      const n = need(f);
      if (Math.hypot(f.dx, f.dy) < n - 0.02) {
        const [wx, wy] = dir(f);
        f.dx = r2(wx * n);
        f.dy = r2(wy * n);
        moved.add(f.id);
        changed = true;
      }
    }
    for (let a = 0; a < out.length; a++)
      for (let b = a + 1; b < out.length; b++) {
        const p = out[a];
        const q = out[b];
        if (!free(p) || !free(q)) continue;
        const d = Math.hypot(q.dx - p.dx, q.dy - p.dy);
        if (d >= GAP - 0.02) continue;
        const [ux, uy] = d > 0.01 ? [(q.dx - p.dx) / d, (q.dy - p.dy) / d] : [-dir(q)[1], dir(q)[0]];
        q.dx = r2(q.dx + ux * (GAP - d + 0.02));
        q.dy = r2(q.dy + uy * (GAP - d + 0.02));
        moved.add(q.id);
        changed = true;
      }
    if (!changed) break;
  }
  for (const f of out) if (moved.has(f.id)) f.yaw = Math.round((Math.atan2(-f.dx, -f.dy) * 180) / Math.PI);
  return { figures: out, moved: [...moved] };
}

/** 离镜头太近的人（在画面最前面显得很大）：挪到产品另一侧（镜像到产品后面），面朝产品，再查一遍不撞车、不叠人。
 * cam 是机位相对产品的位置。骑着 / 拿着 / 手按在车把上扶车的人不挪 */
export function awayFromCam(figs: FigureSpec[], cam: [number, number], ids: string[], bikeYaw = 0, len = 0.8): { figures: FigureSpec[]; moved: string[] } {
  const n = Math.hypot(cam[0], cam[1]);
  if (n < 1e-6) return { figures: figs, moved: [] };
  const u = [cam[0] / n, cam[1] / n];
  const r = (x: number) => Math.round(x * 1000) / 1000;
  const moved: string[] = [];
  const out = figs.map((f) => {
    if (!ids.includes(f.id) || f.onProduct || isCarry(f.pose) || (f.pose === "hold" && f.custom?.handL)) return f;
    const a = f.dx * u[0] + f.dy * u[1];
    if (a <= 0) return f;
    moved.push(f.id);
    const dx = f.dx - 2 * a * u[0];
    const dy = f.dy - 2 * a * u[1];
    return { ...f, dx: r(dx), dy: r(dy), yaw: r((Math.atan2(-dx, -dy) * 180) / Math.PI) };
  });
  return moved.length ? { figures: clearOfProduct(out, bikeYaw, len).figures, moved } : { figures: figs, moved };
}

const ROLE_TAIL = /(?:\s|和|与|跟|还有|以及|爸爸|妈妈|奶奶|爷爷|外婆|外公|儿子|女儿|哥哥|姐姐|弟弟|妹妹|孩子|grandma|grandpa|mom|dad)+$/i;
/** 这个人的动作（一句大白话）：分镜里他自己那段话的第一句，比如「Daniel的手调整平衡车座椅高度…」 */
export function actionFromText(text: string, name: string, members: { name: string }[]): string {
  // 「把 Leo 抱起来」里 Leo 是被抱的，不算他自己的动作
  const esc = name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const own = ownText(text.replace(new RegExp(`把\\s*${esc}`, "gi"), "把他"), name, members)
    .split("。")
    .map((x) => x.replace(ROLE_TAIL, "").replace(/^[，,、；;\s]+|[，,、；;\s]+$/g, ""))
    .find((x) => x.length >= 2);
  return own ? `${name.trim()}${own}`.slice(0, 60) : "";
}

/** 人偶「动作」栏空着：按分镜自动填，用户不用自己写 */
/** 人偶没绑家庭成员（模板抄来的、手动加的）：按分镜里点到的名字绑上同类型的人（骑车的优先绑小孩），不然出图不知道是谁，会画成陌生人 */
export function bindFigures<T extends SetLayout>(l: T, text: string, members: CastMember[]): T {
  if (!l.figures?.some((f) => !f.memberId)) return l;
  const low = text.toLowerCase();
  const named = members.filter((m) => m.name.trim() && low.includes(m.name.trim().toLowerCase()));
  const used = new Set(l.figures.map((f) => f.memberId).filter(Boolean));
  let hit = false;
  const figures = l.figures.map((f) => {
    if (f.memberId) return f;
    const kind = f.onProduct || f.pose === "ride" ? "child" : f.kind;
    const m = named.find((x) => !used.has(x.id) && x.kind === kind) ?? named.find((x) => !used.has(x.id) && x.kind === f.kind);
    if (!m) return f;
    used.add(m.id);
    hit = true;
    return { ...f, memberId: m.id, ...(m.h ? { h: m.h } : {}) };
  });
  return hit ? { ...l, figures } : l;
}

export function fillActions<T extends SetLayout>(l: T, text: string, members: { id: string; name: string }[], others: { name: string }[] = []): T {
  if (!l.figures?.length) return l;
  let hit = false;
  const allNames = [...members, ...others];
  const figures = l.figures.map((f) => {
    if (f.action?.trim() || !f.memberId) return f;
    const m = members.find((x) => x.id === f.memberId);
    const action = m ? actionFromText(text, m.name, allNames) : "";
    if (!action) return f;
    hit = true;
    return { ...f, action };
  });
  return hit ? { ...l, figures } : l;
}
