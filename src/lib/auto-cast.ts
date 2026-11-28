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

export function castLayout(l: SetLayout, text: string, members: CastMember[]): SetLayout {
  if (l.figures?.length) return l;
  const low = text.toLowerCase();
  const named = members.filter((m) => m.name.trim() && low.includes(m.name.trim().toLowerCase())).slice(0, 4);
  if (!named.length) return l;
  const [bx, by] = l.bike ?? [0, 0];
  const n = Math.hypot(l.camPos[0] - bx, l.camPos[1] - by);
  const [ux, uy] = n > 1e-6 ? [(l.camPos[0] - bx) / n, (l.camPos[1] - by) / n] : [0, -1];
  const rider = RIDE.test(text) ? named.find((m) => m.kind === "child") : undefined;
  let k = 0;
  const figures: FigureSpec[] = named.map((m, i) => {
    const id = `a${i + 1}`;
    const who = { memberId: m.id, ...(m.h ? { h: m.h } : {}) };
    if (m === rider) return { id, kind: m.kind, pose: "ride", onProduct: true, dx: 0, dy: 0, yaw: 0, ...who };
    const crouch = new RegExp(`${esc(m.name.trim())}[^，。,.]{0,12}(蹲|的手)`, "i").test(text);
    const s = k % 2 ? -1 : 1;
    const d = (crouch ? 0.45 : 0.7) + 0.4 * Math.floor(k / 2);
    k++;
    const dx = r2(uy * s * d - ux * 0.2);
    const dy = r2(-ux * s * d - uy * 0.2);
    return { id, kind: m.kind, pose: crouch ? "crouch" : "stand", onProduct: false, dx, dy, yaw: Math.round((Math.atan2(-dx, -dy) * 180) / Math.PI), ...who };
  });
  return { ...l, figures, figure: true, source: `${l.source ?? "自动摆位"}，按分镜文字放了 ${figures.length} 个人` };
}
