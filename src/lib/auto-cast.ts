// 正文镜头还没在 3D 里摆过：按分镜文字里点到名字的家庭成员自动放人偶。骑车的小孩骑上去，其他人站在产品两边、略靠后，不挡镜头
import type { FigureKind, FigureSpec } from "@/lib/figures";
import type { SetLayout } from "@/lib/production-repo";

export interface CastMember {
  id: string;
  name: string;
  kind: FigureKind;
  h?: number;
}

const RIDE = /骑|滑行|坐在(车|座)|ride|riding|scoot/i;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const r2 = (x: number) => Math.round(x * 100) / 100;

/** len = 产品长度（米）：人站在车身外面，不和车、不和彼此重叠 */
export function castLayout(l: SetLayout, text: string, members: CastMember[], len = 0.8): SetLayout {
  if (l.figures?.length) return l;
  const low = text.toLowerCase();
  const named = members.filter((m) => m.name.trim() && low.includes(m.name.trim().toLowerCase())).slice(0, 4);
  if (!named.length) return l;
  const [bx, by] = l.bike ?? [0, 0];
  const n = Math.hypot(l.camPos[0] - bx, l.camPos[1] - by);
  const [ux, uy] = n > 1e-6 ? [(l.camPos[0] - bx) / n, (l.camPos[1] - by) / n] : [0, -1];
  const yr = ((l.bikeYaw ?? 0) * Math.PI) / 180;
  const head = [-Math.sin(yr), Math.cos(yr)];
  const halfL = Math.max(0.2, len / 2);
  const halfW = Math.max(0.2, len * 0.28);
  const rider = RIDE.test(text) ? named.find((m) => m.kind === "child") : undefined;
  // 站位：摄影机方向转 ±100°、±140°（在车两侧、略靠后），不站在摄影机和车之间
  const slots = [100, -100, 140, -140];
  let k = 0;
  const figures: FigureSpec[] = named.map((m, i) => {
    const id = `a${i + 1}`;
    const who = { memberId: m.id, ...(m.h ? { h: m.h } : {}) };
    if (m === rider) return { id, kind: m.kind, pose: "ride", onProduct: true, dx: 0, dy: 0, yaw: 0, ...who };
    const crouch = new RegExp(`${esc(m.name.trim())}[^，。,.]{0,12}(蹲|的手)`, "i").test(text);
    const t = (slots[k] * Math.PI) / 180;
    const w = [ux * Math.cos(t) - uy * Math.sin(t), ux * Math.sin(t) + uy * Math.cos(t)];
    const along = w[0] * head[0] + w[1] * head[1];
    const lat = w[0] * head[1] - w[1] * head[0];
    // 车身外缘（椭圆）+ 人的身位：蹲着膝盖往前伸约 0.4 米
    const edge = 1 / Math.hypot(along / halfL, lat / halfW);
    const d = edge + (crouch ? 0.6 : 0.4) + (m.kind === "adult" ? 0.05 : 0) + 0.15 * Math.floor(k / 2);
    k++;
    const dx = r2(w[0] * d);
    const dy = r2(w[1] * d);
    return { id, kind: m.kind, pose: crouch ? "crouch" : "stand", onProduct: false, dx, dy, yaw: Math.round((Math.atan2(-dx, -dy) * 180) / Math.PI), ...who };
  });
  return { ...l, figures, figure: true, source: `${l.source ?? "自动摆位"}，按分镜文字放了 ${figures.length} 个人` };
}
