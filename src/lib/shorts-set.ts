// 短视频场地地图与机位：场地预设、按分镜自动摆机位、运镜（纯函数，客户端和服务端共用）。
// 坐标沿用 Blender：x 东、y 北、z 上，单位米；产品默认放在原点。
import type { SetLayout, SetMove, SetProp } from "@/lib/production-repo";
import { cleanFigures } from "@/lib/figures";
import { parseOp, poseOf } from "@/lib/shorts-operator";
import { productPts, project } from "@/lib/brain-camera";
import { itemAt, productPoint, wallBetween } from "@/lib/stage-rules";
import type { SceneItem } from "@/lib/shorts-scenes";

type V3 = [number, number, number];
const box = (lo: V3, hi: V3, rgb: V3): SetProp => ({ lo, hi, rgb });

const WALL: V3 = [0.86, 0.84, 0.8];
const FLOOR_RUG: V3 = [0.62, 0.55, 0.47];
const SOFA: V3 = [0.45, 0.47, 0.5];
const WOOD: V3 = [0.5, 0.36, 0.24];
const TREE: V3 = [0.16, 0.4, 0.2];
const GIFT: V3 = [0.75, 0.15, 0.15];

const roomWalls = [box([-3.1, 3, 0], [3.1, 3.1, 2.6], WALL), box([-3.1, -3, 0], [-3, 3, 2.6], WALL), box([3, -3, 0], [3.1, 3, 2.6], WALL)];

export interface SetRoom {
  id: string;
  label: string;
  props: SetProp[];
}

export const SET_ROOMS: SetRoom[] = [
  {
    id: "xmas-living",
    label: "圣诞客厅",
    props: [
      ...roomWalls,
      box([-2.2, -1.6, 0], [2.2, 1.9, 0.01], FLOOR_RUG),
      box([-1.6, 2.1, 0], [1.6, 3, 0.85], SOFA),
      box([-0.6, 1.1, 0], [0.6, 1.6, 0.42], WOOD),
      box([1.9, 1.9, 0], [2.8, 2.8, 2.1], TREE),
      box([1.5, 1.4, 0], [1.85, 1.75, 0.3], GIFT),
      box([2.3, 1.3, 0], [2.6, 1.6, 0.22], [0.2, 0.35, 0.7]),
    ],
  },
  {
    id: "living",
    label: "客厅",
    props: [
      ...roomWalls,
      box([-2.2, -1.6, 0], [2.2, 1.9, 0.01], FLOOR_RUG),
      box([-1.6, 2.1, 0], [1.6, 3, 0.85], SOFA),
      box([-0.6, 1.1, 0], [0.6, 1.6, 0.42], WOOD),
      box([-3, -1, 0], [-2.55, 1, 0.6], WOOD),
    ],
  },
  {
    id: "kids-room",
    label: "儿童房",
    props: [...roomWalls, box([-2.2, -1.5, 0], [2.2, 1.5, 0.01], [0.55, 0.65, 0.75]), box([-3, 1.2, 0], [-1.6, 3, 0.55], [0.85, 0.85, 0.9]), box([2.55, -1.2, 0], [3, 1.2, 1.4], WOOD)],
  },
  {
    id: "driveway",
    label: "车道 / 前院",
    props: [
      box([-2, 4, 0], [2, 4.2, 2.6], [0.92, 0.92, 0.9]),
      box([-6, 4.2, 0], [6, 9, 3.2], [0.75, 0.68, 0.6]),
      box([-2, -6, 0], [2, 4, 0.01], [0.62, 0.62, 0.6]),
      box([2, -6, 0], [8, 4, 0.02], [0.36, 0.52, 0.26]),
      box([-8, -6, 0], [-2, 4, 0.02], [0.36, 0.52, 0.26]),
      box([4, 1, 0], [5.5, 2.5, 3.5], TREE),
    ],
  },
  {
    id: "park",
    label: "公园小路",
    props: [box([-1, -12, 0], [1, 12, 0.01], [0.66, 0.6, 0.5]), box([2.5, -2, 0], [4, -0.5, 4], TREE), box([-4.5, 3, 0], [-3, 4.5, 4.5], TREE), box([-3, -3, 0], [-1.6, -2.5, 0.45], WOOD)],
  },
];

export const findRoom = (id: string | undefined) => SET_ROOMS.find((r) => r.id === id) ?? SET_ROOMS[1];

/** 按创意的场景描述猜一个场地 */
export function guessRoom(setting: string): string {
  const s = setting.toLowerCase();
  if (/圣诞|christmas|xmas|节日/.test(s)) return "xmas-living";
  if (/车道|前院|driveway|院子|yard|街|sidewalk/.test(s)) return "driveway";
  if (/公园|park|小路|trail/.test(s)) return "park";
  if (/卧室|儿童房|bedroom|kids room/.test(s)) return "kids-room";
  return "living";
}

export const MOVES: { id: SetMove["kind"]; label: string }[] = [
  { id: "static", label: "固定" },
  { id: "handheld", label: "手持微晃" },
  { id: "push", label: "推近" },
  { id: "pull", label: "拉远" },
  { id: "orbitL", label: "向左环绕" },
  { id: "orbitR", label: "向右环绕" },
  { id: "rise", label: "升高" },
  { id: "lower", label: "降低" },
];

/** 手持微晃预演：第 sec 秒的机位 */
export function shakeLayout(l: SetLayout, sec: number): SetLayout {
  const a = 0.015 + 0.06 * Math.min(1, Math.max(0, l.move?.amount ?? 0.3));
  const w = (f: number, p: number) => Math.sin(sec * f + p) + 0.5 * Math.sin(sec * f * 2.3 + p * 1.7);
  return {
    ...l,
    camPos: [l.camPos[0] + a * w(5.1, 0), l.camPos[1] + a * w(4.3, 1), l.camPos[2] + 0.7 * a * w(6.7, 2)],
    lookAt: [l.lookAt[0] + 0.6 * a * w(3.7, 3), l.lookAt[1] + 0.6 * a * w(4.9, 4), l.lookAt[2] + 0.6 * a * w(5.9, 5)],
  };
}

/** 运镜落幅：起幅 = layout 本身 */
export function moveEnd(l: SetLayout): SetLayout {
  const m = l.move;
  if (!m || m.kind === "static" || m.kind === "handheld") return l;
  const a = Math.min(1, Math.max(0, m.amount));
  const [cx, cy, cz] = l.camPos;
  const [tx, ty] = l.lookAt;
  const dx = cx - tx;
  const dy = cy - ty;
  switch (m.kind) {
    case "push":
      return { ...l, camPos: [tx + dx * (1 - 0.6 * a), ty + dy * (1 - 0.6 * a), cz] };
    case "pull":
      return { ...l, camPos: [tx + dx * (1 + a), ty + dy * (1 + a), cz] };
    case "orbitL":
    case "orbitR": {
      const t = ((m.kind === "orbitL" ? -1 : 1) * 70 * a * Math.PI) / 180;
      return { ...l, camPos: [tx + dx * Math.cos(t) - dy * Math.sin(t), ty + dx * Math.sin(t) + dy * Math.cos(t), cz] };
    }
    case "rise":
      return { ...l, camPos: [cx, cy, cz + 1.5 * a] };
    case "lower":
      return { ...l, camPos: [cx, cy, Math.max(0.1, cz - 1.5 * a)] };
  }
}

export const lerpLayout = (a: SetLayout, b: SetLayout, t: number): SetLayout => {
  const f = (x: number, y: number) => x + (y - x) * t;
  const v = (p: V3, q: V3): V3 => [f(p[0], q[0]), f(p[1], q[1]), f(p[2], q[2])];
  return { ...a, camPos: v(a.camPos, b.camPos), lookAt: v(a.lookAt, b.lookAt), lens: f(a.lens, b.lens) };
};

/** 写进视频提示词的运镜（英文） */
/** 拍法粗分：低机位（蹲 / 坐地拍）、特写、站着拍；一条视频全是同一种就像固定机位 */
export function camKind(l: SetLayout): "low" | "close" | "stand" {
  if (l.camPos[2] < 1) return "low";
  return /\bclose-up\b/.test(layoutText(l)) ? "close" : "stand";
}

export function moveText(l: SetLayout | null | undefined): string {
  const m = l?.move;
  if (!m) return "";
  const amt = m.amount > 0.66 ? "strong" : m.amount > 0.33 ? "moderate" : "slight";
  const map: Record<SetMove["kind"], string> = {
    static: "Camera: locked off, no camera movement.",
    // 和 KB002 一样让视频模型自己出手持晃动（三脚架画面太僵、像渲染）；只写站在原地，防推近
    handheld: "Camera: handheld phone held by a parent who stays in one spot: light but clearly visible natural hand shake, small drifts and a slight tilt; not stabilized. They never walk forward or zoom, so people and product stay about the same size in frame.",
    push: `Camera: ${amt} slow push-in toward the subject.`,
    pull: `Camera: ${amt} slow pull-back away from the subject.`,
    orbitL: `Camera: ${amt} orbit to the left around the subject, keeping it centered.`,
    orbitR: `Camera: ${amt} orbit to the right around the subject, keeping it centered.`,
    rise: `Camera: ${amt} crane up while looking at the subject.`,
    lower: `Camera: ${amt} lower down toward the subject.`,
  };
  return map[m.kind];
}

const CAMERA_MOVE =
  /\b(push(es|ed|ing)?[- ]?in|pull(s|ed|ing)?[- ]?(back|out)|zoom(s|ed|ing)?|dolly|dollies|orbit(s|ed|ing)?|crane(s|d)?|tracking shot|(slight |light |gentle )?handheld( camera)?( shake| follow(ing)?)?|camera (follow|shake)s?|camera (slowly |gently )?(moves|glides|drifts|circles|rotates|follows|rises|lowers|pushes|pulls|tracks|pans|tilts))\b/i;

/** 运镜只听「运镜」选项：动作文字里写的推近、环绕等删掉。两边打架时（镜头不让动又要推近），模型会让产品自己动 */
export function dropCameraMoves(text: string): string {
  return text
    .trim()
    .split(/(?<=[.!?])\s+/)
    .map((sen) =>
      sen
        .split(/,\s*/)
        .filter((c) => !CAMERA_MOVE.test(c))
        .join(", ")
        .trim(),
    )
    .filter((x) => x && !/^[.,!?\s]+$/.test(x))
    .map((x) => (/[.!?]$/.test(x) ? x : `${x}.`))
    .join(" ");
}

/** 写进首帧提示词的机位（英文），和 3D 构图图一起交给 AI */
export function layoutText(l: SetLayout): string {
  // 和 3D 摆位描述同一算法：产品中部（离地 0.3 米）沿镜头方向的深度
  const t = l.bike ? [l.bike[0], l.bike[1], 0.3] : l.lookAt;
  const f = [0, 1, 2].map((k) => l.lookAt[k] - l.camPos[k]);
  const fn = Math.hypot(f[0], f[1], f[2]) || 1;
  const d = [0, 1, 2].reduce((acc, k) => acc + (t[k] - l.camPos[k]) * (f[k] / fn), 0);
  // 景别按产品（约 0.6 米高）占画面高度的比例算，和摆位描述里的「large / medium / small」一致；焦段也算进去
  const tanV = 18 / (l.lens || 44) / (l.aspect || 9 / 16);
  const frac = d > 0.05 ? 0.6 / (2 * d * tanV) : 1;
  const size = frac > 0.7 ? "close-up" : frac > 0.45 ? "medium close shot" : frac > 0.2 ? "medium shot" : frac > 0.13 ? "full shot, whole bodies in view" : "wide shot";
  const h = l.camPos[2] < 0.6 ? "low angle near the floor" : l.camPos[2] > 1.7 ? "high angle looking down" : "eye level";
  return [`Camera: ${Math.round(l.lens)}mm, ${size}, ${h}, about ${l.camPos[2].toFixed(1)} m above the floor, about ${d.toFixed(1)} m from the product.`, facingText(l), l.move?.kind === "handheld" ? "Handheld phone snapshot: horizon tilted a couple of degrees, framing slightly off-center, a touch of motion blur on fast-moving hands." : ""].filter(Boolean).join(" ");
}

/** 本镜机位相对产品的角度，换算成 render_product.py 的参数（az -90 正前、0 左侧、90 正后、180 右侧） */
export function productAngle(l: SetLayout): { azimuth_deg: number; elevation_deg: number; roll_deg: number; pitch_deg: number } {
  const yaw = ((l.bikeYaw ?? 0) * Math.PI) / 180;
  const b = [-Math.sin(yaw), Math.cos(yaw)];
  const [bx, by] = l.bike ?? [0, 0];
  const cx = l.camPos[0] - bx;
  const cy = l.camPos[1] - by;
  const phi = (Math.atan2(cy * b[0] - cx * b[1], cx * b[0] + cy * b[1]) * 180) / Math.PI;
  const el = (Math.atan2(l.camPos[2] - l.lookAt[2], Math.hypot(cx, cy)) * 180) / Math.PI;
  return { azimuth_deg: Math.round(phi - 90), elevation_deg: Math.round(Math.max(2, el)), roll_deg: Math.round(l.bikeRoll ?? 0), pitch_deg: Math.round(l.bikePitch ?? 0) };
}

/** 产品在画面里的朝向（按 3D 构图算；KB002 模型实测：朝向 0° 车头朝 +y） */
export function productView(l: SetLayout): { kind: "head" | "front34" | "side" | "rear34" | "rear"; lr: "left" | "right"; deg: number } | null {
  if (!l.bike) return null;
  const yaw = ((l.bikeYaw ?? 0) * Math.PI) / 180;
  const b = [-Math.sin(yaw), Math.cos(yaw)];
  const fx = l.lookAt[0] - l.camPos[0];
  const fy = l.lookAt[1] - l.camPos[1];
  const n = Math.hypot(fx, fy) || 1;
  const along = (b[0] * fx + b[1] * fy) / n;
  const side = (b[0] * fy - b[1] * fx) / n;
  const a = Math.abs((Math.atan2(side, -along) * 180) / Math.PI);
  return { kind: a < 22.5 ? "head" : a < 67.5 ? "front34" : a < 112.5 ? "side" : a < 157.5 ? "rear34" : "rear", lr: side > 0 ? "right" : "left", deg: Math.round(a) };
}

/** 骑着走的镜头：按 3D 车头朝向写明车往画面哪边走（文字写「从某人身边经过」时，视频 AI 常让车倒着退过去） */
export function rideDirText(l: SetLayout): string {
  const pv = productView(l);
  if (!pv || pv.kind === "head" || pv.kind === "rear") return "";
  return `Its front points to the ${pv.lr} of the frame, so it only ever rolls toward the ${pv.lr} side of the frame, never toward the ${pv.lr === "left" ? "right" : "left"}; if the camera follows it, the background slides the other way.`;
}

/** 产品照标签 → 拍的角度（0 车头正面，180 正后方）；细节照返回 null */
export function photoAngle(label: string): { deg: number; lr?: "left" | "right" } | null {
  const t = label.toLowerCase();
  if (/logo|seat|wheel|basket|detail|座|轮|筐|标|细节/.test(t)) return null;
  const lr = /左|left/.test(t) ? "left" : /右|right/.test(t) ? "right" : undefined;
  const deg = /(后|back|rear).*45|45.*(后|back|rear)/.test(t)
    ? 135
    : /背|后|back|rear/.test(t)
      ? 180
      : /侧|side/.test(t)
        ? 90
        : /45|斜|hero/.test(t)
          ? 45
          : /正|前|front/.test(t)
            ? 0
            : null;
  return deg === null ? null : { deg, lr };
}

/** 侧面 / 45° 照没写拍的是左边还是右边 */
export function sideUnknown(label: string): boolean {
  const a = photoAngle(label);
  return !!a && a.deg % 180 !== 0 && !a.lr;
}

/** 挑和这一镜拍车角度最接近的产品照；左右写明且相反的往后排。
 * 看得到车侧面的镜头不用没写左右的侧面 / 45° 照：它可能拍的是另一边，出图会照着把车头画反 */
/** 这张实物照能不能当这一镜的同角度照：看得到车侧面时，没写左右、或拍的是另一边的都不行（等于镜像，车头会画反） */
export function photoUsable(pv: { deg: number; lr: "left" | "right" }, label: string): boolean {
  const a = photoAngle(label);
  if (!a || a.deg % 180 === 0 || pv.deg <= 22.5 || pv.deg >= 157.5) return true;
  return a.lr === pv.lr;
}

/** 附带的实物照能不能发：细节照都行；方向照要能当同侧照用，且和这一镜拍车的方向差不到 90°（不然出图 AI 会把前后混着画） */
/** 产品资料写了 T 形车把 */
export const T_BAR_RE = /T\s*形(车把|把手)|T-shaped handlebar|T-bar/i;

/** 车把裁图的来源：正后方或正前方的实物照（T 形一眼看得出立管接在横杆正中间），白底照优先 */
export function handlebarSource<T extends { angle: string; kind?: string }>(photos: T[]): (T & { from: "behind" | "front" }) | null {
  const deg = (p: T) => photoAngle(p.angle)?.deg;
  const rank = (p: T) => (deg(p) === 180 ? 0 : 2) + (p.kind === "white_photo" ? 0 : 1);
  const best = photos.filter((p) => deg(p) === 180 || deg(p) === 0).sort((a, b) => rank(a) - rank(b))[0];
  return best ? { ...best, from: deg(best) === 180 ? "behind" : "front" } : null;
}

export const handlebarRefText = (from: "behind" | "front") =>
  `is a close-up of the T-shaped handlebar cut from a real photo taken from straight ${from === "behind" ? "behind" : "in front of"} the product: the stem meets the crossbar exactly at its middle, both halves the same length. Copy only this handlebar shape; which way it points comes from the 3D blocking`;

export function extraPhotoOk(pv: { deg: number; lr: "left" | "right" }, label: string): boolean {
  const a = photoAngle(label);
  return !a || (photoUsable(pv, label) && Math.abs(a.deg - pv.deg) < 90);
}

export function nearestPhoto<T extends { angle: string }>(pv: { deg: number; lr: "left" | "right" }, photos: T[]): T | null {
  let best: T | null = null;
  let score = Infinity;
  const sidedView = pv.deg > 22.5 && pv.deg < 157.5;
  for (const p of photos) {
    const a = photoAngle(p.angle);
    if (!a) continue;
    if (sidedView && !photoUsable(pv, p.angle)) continue;
    const d = Math.abs(pv.deg - a.deg) + (a.deg % 180 === 0 ? 0 : a.lr === pv.lr ? 0 : a.lr ? 40 : 5);
    if (d < score) [best, score] = [p, d];
  }
  return best;
}

/** 左右一样的产品：左/右面的照片翻转后当另一面用，返回翻转后的角度名；正面、背面、细节、没写左右的返回 null */
export function mirrorAngle(label: string): string | null {
  const a = photoAngle(label);
  if (!a?.lr || a.deg % 180 === 0) return null;
  const L = a.lr === "left" ? "右" : "左";
  return a.deg === 90 ? `${L}侧` : a.deg < 90 ? `${L}前 45°` : `${L}后 45°`;
}

/** 镜头拍得到车的左/右面，却没有这一面的实物照：返回该补拍的角度（出图前拦下，不然侧面零件只能靠猜） */
export function missingSidePhoto(pv: { kind: string; deg: number; lr: "left" | "right" } | null, angles: string[]): string | null {
  if (!pv || pv.deg <= 22.5 || pv.deg >= 157.5) return null;
  const ok = angles.some((t) => {
    const a = photoAngle(t);
    return !!a && a.deg % 180 !== 0 && a.lr === pv.lr;
  });
  if (ok) return null;
  const L = pv.lr === "left" ? "左" : "右";
  return pv.kind === "front34" ? `${L}前 45°` : pv.kind === "rear34" ? `${L}后 45°` : `${L}侧`;
}

function viewPhrase(pv: NonNullable<ReturnType<typeof productView>>): string {
  const lr = pv.lr;
  return {
    head: "head-on, its front end facing the camera",
    front34: `front three-quarter view, its front end pointing toward the camera and to frame ${lr}`,
    side: `pure side profile, its front end pointing to frame ${lr}, showing its ${lr} side`,
    rear34: `rear three-quarter view, its front end pointing away from the camera and to frame ${lr}`,
    rear: "seen from behind, its front end pointing away from the camera",
  }[pv.kind];
}

export function facingText(l: SetLayout): string {
  const pv = productView(l);
  if (!pv) return "";
  const view = viewPhrase(pv);
  return `Product orientation (exactly as in the 3D blocking, never mirrored or turned): ${view}.`;
}

const has = (s: string, re: RegExp) => re.test(s.toLowerCase());
/** 写了表情 / 反应的镜头：要拍到脸，车头（骑车人的脸）得朝着镜头 */
/** 发实物照时写明它拍的是哪一面、这一镜车头朝哪：只照零件，不照朝向 */
export function photoFacingNote(pv: NonNullable<ReturnType<typeof productView>>, label: string): string {
  const a = photoAngle(label);
  if (!a) return "";
  const s = a.lr ? `${a.lr} ` : "";
  const what = a.deg === 0 ? "front" : a.deg === 180 ? "back" : a.deg === 90 ? `${s}side` : a.deg === 45 ? `front ${s}three-quarter view` : `rear ${s}three-quarter view`;
  const other = a.deg % 180 !== 0 && a.lr && a.lr !== pv.lr && pv.deg > 22.5 && pv.deg < 157.5;
  return `This photo shows the product's ${what}${other ? ", the opposite side from this shot" : ""}: copy only its parts, colors and logo, never which way it faces. In this shot the product is ${viewPhrase(pv)}.`;
}

/** 镜头朝另一边拍、每个人都有带衣服的定妆照：不发上一镜画面（出图会照抄它的远近、眼神和车头朝向） */
export const keepPrevFrame = (turned: boolean, castCovered: boolean) => !(turned && castCovered);

/** 骑车的人写了表情 / 回头，镜头却在车后面拍不到脸（出图 AI 会自己把车转过来，车头就反了）。
 * 机位栏没写从后面拍：把车头转向镜头（turn）；写了从后面拍：车不动，机位挪到车的侧面（side） */
export function faceFix(view: ReturnType<typeof productView>, backCam: boolean, figs: { onProduct: boolean; action?: string }[]): "turn" | "side" | null {
  if (!(view?.kind === "rear" || view?.kind === "rear34") || !figs.some((f) => f.onProduct && FACE_RE.test(f.action ?? ""))) return null;
  return backCam ? "side" : "turn";
}

/** 机位绕车转到侧面稍偏后（离车头 100°，同一侧）：还是「从后面跟拍」的感觉，回头的脸拍得到。距离、高度不变 */
export function sideCam(l: SetLayout, deg = 100): Pick<SetLayout, "camPos" | "lookAt"> {
  const [bx, by] = l.bike ?? [0, 0];
  const y = ((l.bikeYaw ?? 0) * Math.PI) / 180;
  const h = [-Math.sin(y), Math.cos(y)];
  const r = [h[1], -h[0]];
  const ux = l.camPos[0] - bx;
  const uy = l.camPos[1] - by;
  const dist = Math.hypot(ux, uy) || 1.6;
  const sd = ux * r[0] + uy * r[1] < 0 ? -1 : 1;
  const a = (deg * Math.PI) / 180;
  const u = [h[0] * Math.cos(a) + sd * r[0] * Math.sin(a), h[1] * Math.cos(a) + sd * r[1] * Math.sin(a)];
  return { camPos: [rd(bx + u[0] * dist), rd(by + u[1] * dist), l.camPos[2]], lookAt: [bx, by, l.lookAt[2]] };
}

/** 机位栏明确写了从后面拍 */
export const BACK_CAM = /后方|背后|背面|侧后|车后|behind|from the back|rear/i;
export const FACE_RE = /笑|哭|惊讶|惊喜|表情|反应|咧嘴|嘴角|撅嘴|吐舌|皱眉|眉开眼笑|开心|激动|兴奋|得意|害羞|眼睛一亮|回头|beam|frown|pout|grin|smil|laugh|cry|react|surpris|excit|glanc|look(?:s|ing)? back/i;

/** 按分镜文字自动摆一个起始机位（之后用户在 3D 布景里拖） */
const rd = (x: number) => Math.round(x * 100) / 100;
export const MAX_GROUND_PCT = 15;
export const TARGET_GROUND_PCT = 11;
export const PRODUCT_EDGE_PCT = 4;
export const PRODUCT_HEIGHT_PCT = 25;
export const PRODUCT_WIDTH_PCT = 35;
export const PRODUCT_FRAMING_RULE = `Show the whole product with at least ${PRODUCT_EDGE_PCT}% clearance from each frame edge, including every wheel or foot. The product occupies at least ${PRODUCT_HEIGHT_PCT}% of frame height or ${PRODUCT_WIDTH_PCT}% of width. Frame the people and product together; avoid excess ground (at most ${MAX_GROUND_PCT}% below the product) without sacrificing edge clearance.`;
export const PRODUCT_LOGO_RULE = "When its real branded surface faces the camera, keep the existing product logo in focus, unobstructed and legible, at its true size and location. Never invent branding, enlarge the mark or turn the product against the chosen angle.";
export const PRODUCT_MOTION_RULE = "Show the scripted interaction actually taking place at natural speed, with visible changes in hands, body, gaze or product position as appropriate. If the pose is intentionally held, keep the person alive with natural small movements. Camera drift alone is not subject motion. Do not invent an incompatible action or make the product move by itself.";
export const isPresentationIssue = (text: string) => /构图展示：|产品展示：|产品标志：|人物动作：/.test(text);

function productEnvelope(l: SetLayout, len: number, height: number, width: number): V3[] {
  if (!l.bike) return [];
  const pose = { ...l, bikeLift: l.bikeLift ?? l.bikeGround };
  const points: V3[] = [];
  for (const x of [-len / 2, len / 2]) for (const z of [-width / 2, width / 2]) for (const y of [0, height]) {
    const [u, v, negY] = productPoint(pose, [x, y, z]);
    points.push([u, -negY, v]);
  }
  return points;
}

export function productPresentation(l: SetLayout, len = 0.8, height = 0.6, width = len * 0.45) {
  const points = productEnvelope(l, len, height, width).map((p) => project(l, p));
  if (!points.length || points.some((p) => !p)) return { safe: false, large: false };
  const xs = points.map((p) => p![0]);
  const ys = points.map((p) => p![1]);
  const limit = 1 - 2 * PRODUCT_EDGE_PCT / 100;
  return {
    safe: [...xs, ...ys].every((n) => Math.abs(n) <= limit),
    large: 50 * (Math.max(...ys) - Math.min(...ys)) >= PRODUCT_HEIGHT_PCT ||
      50 * (Math.max(...xs) - Math.min(...xs)) >= PRODUCT_WIDTH_PCT,
  };
}

const wheelContacts = (l: SetLayout, len: number): V3[] => [-0.4, 0.4].map((t) => {
  const [x, z, negY] = productPoint({ ...l, bikeLift: l.bikeLift ?? l.bikeGround }, [len * t, 0, 0]);
  return [x, -negY, z];
});

export function productGroundPct(l: SetLayout, len = 0.8): number | null {
  if (!l.bike) return null;
  const visible = wheelContacts(l, len).map((p) => project(l, p)).filter((p) => p && Math.abs(p[0]) <= 1 && Math.abs(p[1]) <= 1);
  return visible.length ? 50 * (1 + Math.min(...visible.map((p) => p![1]))) : null;
}

export function productGroundBlock(l: SetLayout, len: number): string {
  const pct = productGroundPct(l, len);
  if (pct === null) return "画面里看不到车轮落点：退回构图，在 3D 点「按构图规则对准」，再保存并确认构图。";
  return pct > MAX_GROUND_PCT
    ? `车轮下方空地约占画面 ${pct.toFixed(1)}%，超过 ${MAX_GROUND_PCT}%：退回构图，在 3D 点「按构图规则对准」，再保存并确认构图。`
    : "";
}

export function lowerProductFrame(l: SetLayout, len = 0.8, height = 0.6, width = len * 0.45): SetLayout {
  if (!l.bike) return l;
  const [x, y] = l.bike;
  const bottom = l.bikeGround ?? 0;
  const floor = (c: SetLayout) => productGroundPct(c, len) ?? Infinity;
  const initial = productPresentation(l, len, height, width);
  if (initial.safe && initial.large && floor(l) <= TARGET_GROUND_PCT) return l;
  const visible = (c: SetLayout, p: V3, limit: number) => {
    const q = project(c, p);
    return q !== null && Math.abs(q[0]) <= limit && Math.abs(q[1]) <= limit;
  };
  const faces: V3[] = (l.figures ?? []).map((f) => {
    const h = f.h ?? (f.kind === "adult" ? 1.7 : 1);
    const z = f.onProduct ? 0.75 * h + bottom : h * (f.pose === "sit" ? 0.55 : f.pose === "crouch" ? 0.6 : 0.92);
    return f.onProduct ? [x, y, z] : [x + f.dx, y + f.dy, z];
  });
  const protectedFaces = faces.filter((p) => visible(l, p, 0.98));
  const dx = l.camPos[0] - x, dy = l.camPos[1] - y;
  const radius = Math.hypot(dx, dy) || 1;
  const bounds = productEnvelope(l, len, height, width);
  const limit = 1 - 2 * PRODUCT_EDGE_PCT / 100;
  let best: { layout: SetLayout; score: number } | undefined;
  for (const scale of [1, 0.94, 1.06, 0.86, 1.14, 0.76, 1.25, 0.66, 1.4, 0.55, 1.6, 0.45, 1.9, 0.36, 2.3, 2.8, 3.5]) {
    const camPos: V3 = [x + (dx || (!dy ? -1 : 0)) * scale, y + dy * scale, l.camPos[2]];
    const centers: [number, number][] = scale === 1 ? [[l.lookAt[0], l.lookAt[1]], [x, y]] : [[x, y]];
    for (const [ax, ay] of centers) for (let step = -30; step <= 110; step++) {
      const next = { ...l, camPos, lookAt: [ax, ay, l.lookAt[2] + radius * step / 150] as V3 };
      const points = bounds.map((p) => project(next, p));
      if (points.some((p) => !p || Math.abs(p[0]) > limit || Math.abs(p[1]) > limit)) continue;
      const ys = points.map((p) => p![1]), xs = points.map((p) => p![0]);
      const large = (Math.max(...ys) - Math.min(...ys)) * 50 >= PRODUCT_HEIGHT_PCT || (Math.max(...xs) - Math.min(...xs)) * 50 >= PRODUCT_WIDTH_PCT;
      const missing = protectedFaces.filter((p) => !visible(next, p, 0.98)).length;
      const ground = floor(next);
      if (!missing && large && ground <= TARGET_GROUND_PCT) return next;
      const score = missing * 1000 + (large ? 0 : 100) + Math.abs(ground - TARGET_GROUND_PCT) + Math.abs(scale - 1);
      if (!best || score < best.score) best = { layout: next, score };
    }
  }
  return best?.layout ?? l;
}

/** 正文镜头按真实手机广告构图对准主体：摄影机方向不变，拉到产品和旁边的人占画面一半左右、车轮着地点在画面约 85% 高度；机位不高于 1.4 米（家长站着，手机在胸口） */
export function frameShot(l: SetLayout, minH = 0, len = 0.8, height = 0.6, width = len * 0.45): Pick<SetLayout, "camPos" | "lookAt"> {
  const [bx, by] = l.bike ?? [0, 0];
  const figs = l.figures ?? [];
  const tan = 32 / l.lens;
  const h = figs.some((f) => f.onProduct) ? 1 : figs.some((f) => !f.onProduct && f.kind !== "adult") ? 0.95 : 0.6;
  const n = Math.hypot(l.camPos[0] - bx, l.camPos[1] - by);
  let [ux, uy] = n > 1e-6 ? [(l.camPos[0] - bx) / n, (l.camPos[1] - by) / n] : [0, -1];
  // 有人骑车时不拍背影：转到车头斜前方 40°（同一侧），看得到孩子的脸和车头
  const yr = ((l.bikeYaw ?? 0) * Math.PI) / 180;
  const head = [-Math.sin(yr), Math.cos(yr)];
  if (figs.some((f) => f.onProduct) && ux * head[0] + uy * head[1] < 0.3) {
    const right = [head[1], -head[0]];
    const sd = ux * right[0] + uy * right[1] >= 0 ? 1 : -1;
    const c = Math.cos((40 * Math.PI) / 180);
    const si = Math.sin((40 * Math.PI) / 180) * sd;
    [ux, uy] = [head[0] * c + right[0] * si, head[1] * c + right[1] * si];
  }
  // 旁边的人中心进画面就行（按横向偏移算，站在车后面的人不用拉远）：真实广告里大人常只露半边身子、手和腿
  const half = Math.max(0.45, ...figs.filter((f) => !f.onProduct).map((f) => Math.abs(f.dx * uy - f.dy * ux)));
  let d = Math.max(0.6, h / (0.5 * 2 * tan), half / (18 / l.lens));
  // 拍的人站着时手机不会低于胸口（minH）
  const camH = Math.max(minH, Math.min(l.camPos[2], 1.4));
  // 家长站着拍、旁边有站着的大人：离那个大人至少 1.7 米，从头到膝盖都进画面，不在镜头前显得特别大
  const tall = camH >= 1.2 ? figs.filter((f) => !f.onProduct && f.kind === "adult" && f.pose !== "crouch" && f.pose !== "sit") : [];
  while (d < 4 && tall.some((f) => Math.hypot(ux * d - f.dx, uy * d - f.dy) < 1.7)) d += 0.05;
  const off = Math.atan((0.85 - 0.5) * 2 * tan);
  const z = Math.min(camH, Math.max(0.2, camH - d * Math.tan(Math.atan(camH / d) - off)));
  const framed = lowerProductFrame({ ...l, camPos: [rd(bx + ux * d), rd(by + uy * d), rd(camH)], lookAt: [bx, by, rd(z)] }, len, height, width);
  return { camPos: framed.camPos, lookAt: framed.lookAt };
}

/** 按分镜摆好人以后（还没保存过的镜头）：家长站着拍时，车和人都进画面，车离镜头至少 1.4 米、站着的大人至少 2 米；
 * 有人在离车远的地方（如坐在沙发上），机位换到车前面、隔着车拍过去，两边都拍得到 */
export function fitPeople(l: SetLayout, len = 0.8, items: SceneItem[] = [], orig: SetLayout = l): SetLayout {
  const figs = (l.figures ?? []).filter((f) => !f.onProduct);
  if (!figs.length || l.camPos[2] < 1.2) return l;
  const [bx, by] = l.bike ?? [0, 0];
  const n0 = Math.hypot(l.camPos[0] - bx, l.camPos[1] - by);
  let [ux, uy] = n0 > 1e-6 ? [(l.camPos[0] - bx) / n0, (l.camPos[1] - by) / n0] : [0, -1];
  const far = figs.filter((f) => Math.hypot(f.dx, f.dy) > 1.2);
  if (far.length) {
    const cx = far.reduce((a, f) => a + f.dx, 0) / far.length;
    const cy = far.reduce((a, f) => a + f.dy, 0) / far.length;
    const n = Math.hypot(cx, cy);
    const side = Math.sign(-cx * uy + cy * ux) || 1;
    const a = (20 * Math.PI) / 180 * side;
    const [px, py] = [-cx / n, -cy / n];
    [ux, uy] = [px * Math.cos(a) - py * Math.sin(a), px * Math.sin(a) + py * Math.cos(a)];
  }
  const pts: [number, number][] = [[0, 0], ...figs.map((f) => [f.dx, f.dy] as [number, number])];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const t = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const tall = figs.filter((f) => f.kind === "adult" && f.pose !== "crouch" && f.pose !== "sit");
  // 要进画面的点：产品外框 8 个角，每个人的脚和头（坐着 / 蹲着头低一些）
  const H = (f: (typeof figs)[number]) => f.h ?? (f.kind === "adult" ? 1.7 : 1);
  const head = (f: (typeof figs)[number]) => (f.pose === "sit" ? 0.55 : f.pose === "crouch" ? 0.6 : 0.92) * H(f);
  const riders = (l.figures ?? []).filter((f) => f.onProduct);
  const need = [
    ...productPts({ bike: [bx, by], bikeYaw: l.bikeYaw ?? 0, len, h: 0.6, items: [], people: [] }),
    ...figs.flatMap((f) => [[bx + f.dx, by + f.dy, 0.05], [bx + f.dx, by + f.dy, head(f)]] as [number, number, number][]),
    ...riders.map((f) => [bx, by, 0.75 * H(f)] as [number, number, number]),
  ];
  // 谁也不挡谁：站在旁边的人和车、人和人在画面里左右要错开（骑车的人在车上不算）
  // 按身宽算：大人半宽 0.25 米、小孩 0.18 米、车半宽约 0.3 倍车长；在画面里左右重叠就算挡住
  // 手放在车上的人（推车、握车把）本来就贴着车：站在车后面和车叠着没关系，挡在车前面才算
  const bodies: { p: [number, number, number]; w: number; touch?: boolean }[] = [
    { p: [bx, by, 0.3], w: 0.3 * len },
    ...figs.map((f) => ({ p: [bx + f.dx, by + f.dy, 0.5 * H(f)] as [number, number, number], w: f.kind === "adult" ? 0.25 : 0.18, touch: !!f.custom?.handL && Math.hypot(f.dx, f.dy) < 1 })),
  ];
  const apart = (cam: Pick<SetLayout, "camPos" | "lookAt" | "lens">) => {
    const q = bodies.map((b) => {
      const s = project(cam, b.p);
      const dist = Math.hypot(b.p[0] - cam.camPos[0], b.p[1] - cam.camPos[1]) || 1;
      return s ? { x: s[0], half: b.w / (dist * (18 / cam.lens)), dist, touch: b.touch } : null;
    });
    let ov = 0;
    for (let a = 0; a < q.length; a++) for (let b = a + 1; b < q.length; b++) if (q[a] && q[b] && !(a === 0 && q[b]!.touch && q[b]!.dist > q[0]!.dist)) ov += Math.max(0, (q[a]!.half + q[b]!.half) * 0.9 - Math.abs(q[a]!.x - q[b]!.x));
    return ov;
  };
  // 完全不挡的机位找不到：用挡得最少的那个
  let best: { ov: number; l: SetLayout } | null = null;
  // 先试原方向附近，挡住了再绕着转，最多转到对面
  for (const deg of [0, 20, -20, 40, -40, 60, -60, 80, -80, 100, -100, 120, -120, 140, -140, 160, -160, 180])
  for (let d = 1.2; d <= 3.6; d += 0.05) {
    const a = (deg * Math.PI) / 180;
    const [vx, vy] = [ux * Math.cos(a) - uy * Math.sin(a), ux * Math.sin(a) + uy * Math.cos(a)];
    const c = [t[0] + vx * d, t[1] + vy * d];
    if (Math.hypot(c[0], c[1]) < 1.4 || !tall.every((f) => Math.hypot(f.dx - c[0], f.dy - c[1]) >= 2)) continue;
    const at: [number, number] = [bx + c[0], by + c[1]];
    if (items.length && (wallBetween(at, l.camPos[2], items) || itemAt(at, l.camPos[2], items))) continue;
    for (const z of [l.lookAt[2], 0.6, 0.8]) {
      const cam = { camPos: [at[0], at[1], l.camPos[2]] as [number, number, number], lookAt: [bx + t[0], by + t[1], z] as [number, number, number], lens: l.lens };
      if (!need.every((p) => {
        const q = project(cam, p);
        return q !== null && Math.abs(q[0]) <= 0.92 && Math.abs(q[1]) <= 0.92;
      })) continue;
      const ov = apart(cam);
      const out: SetLayout = { ...l, camPos: [rd(cam.camPos[0]), rd(cam.camPos[1]), l.camPos[2]], lookAt: [rd(cam.lookAt[0]), rd(cam.lookAt[1]), rd(z)], source: `${l.source ?? ""}，机位按人的位置拉开` };
      if (ov === 0) return out;
      if (!best || ov < best.ov) best = { ov, l: out };
    }
  }
  if (best) return best.l;
  // 房间小、这个焦段拍不全：换广一点的焦段再找（最广 28mm，仍是手机主摄的样子）
  if (l.lens > 30) return fitPeople({ ...l, lens: l.lens >= 40 ? 35 : 28 }, len, items, orig);
  return orig;
}

export function autoLayout(shot: { camera: string; description: string; operator?: string }, index: number): SetLayout {
  const t = `${shot.camera} ${shot.description}`;
  // 没写高低机位就按拍摄者姿势的手机高度（站着 1.5 米、蹲着 0.75 米……），和机位检查一致
  const op = parseOp(shot.operator);
  const [dist, lens] = has(t, /特写|close-up|closeup|macro/) ? [0.9, 50] : has(t, /近景/) ? [1.5, 50] : has(t, /全景|远景|wide|establish/) ? [2.7, 35] : [2.4, 44];
  // 高低机位也只认机位栏（画面里「Emily 蹲在旁边」是人的动作，不是机位）
  const c = shot.camera;
  const camH = has(c, /低机位|低角度|地面|low angle|floor|蹲拍|蹲着拍/) ? 0.5 : has(c, /俯|top|high angle|overhead/) ? 2 : poseOf(op.pose).camH;
  // 相邻镜头换角度，避免直接切像跳帧（≥ 30°）
  const az0 = [-35, 25, -65, 50, -10, 75, -45, 15][index % 8];
  // 机位栏写了从后面拍、画面又要看脸（笑、回头）：放到车的侧面稍偏后，不从正后方拍背影
  const az = ((has(c, BACK_CAM) && has(t, FACE_RE) ? Math.sign(az0) * 80 : az0) * Math.PI) / 180;
  // 运镜默认手持微晃；只认机位栏里明确写的运镜（画面里「推车」「拉着手」不算推拉镜头）
  const move: SetMove = has(c, /推近|推进|推镜|镜头推|push[- ]?in|dolly[- ]?in/) ? { kind: "push", amount: 0.5 } : has(c, /拉远|拉镜|镜头拉|pull[- ]?(?:back|out)|dolly[- ]?out/) ? { kind: "pull", amount: 0.5 } : has(c, /环绕|orbit/) ? { kind: "orbitR", amount: 0.5 } : has(c, /固定机位|三脚架|tripod|locked[- ]?off/) && !has(c, /手持/) ? { kind: "static", amount: 0 } : { kind: "handheld", amount: 0.3 };
  return {
    lens,
    camPos: [Math.round(dist * Math.sin(az) * 100) / 100, Math.round(-dist * Math.cos(az) * 100) / 100, camH],
    lookAt: [0, 0, 0.35],
    bike: [0, 0],
    // 表情镜头车头朝镜头（默认机位都在 -y 一侧，车头朝 +y 就只拍到后背）
    // 拍车把、脚踏、前轮的近景特写：车头朝镜头斜着，手和脚才拍得清（从后面拍只看到后筐）
    bikeYaw: !has(c, BACK_CAM) && (has(t, FACE_RE) || has(c, /正面|迎面|front/) || (dist <= 1.5 && has(shot.description, /车把|把手|脚踏|前轮|前篮|handlebar|pedal|front wheel|front basket/))) ? 180 : 0,
    figure: has(t, /孩子|女儿|儿子|宝宝|child|kid|toddler|boy|girl/),
    aspect: 9 / 16,
    source: "按分镜自动摆的起始机位",
    move,
  };
}

const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);

export function cleanLayout(l: unknown): SetLayout | null {
  if (!l || typeof l !== "object") return null;
  const x = l as Partial<SetLayout>;
  const v3 = (p: unknown) => (Array.isArray(p) && p.length === 3 && p.every((k) => num(k, -1e3, 1e3) !== null) ? (p as V3) : null);
  const lens = num(x.lens, 8, 400);
  const camPos = v3(x.camPos);
  const lookAt = v3(x.lookAt);
  if (lens === null || !camPos || !lookAt) return null;
  const bike = Array.isArray(x.bike) && x.bike.length === 2 && x.bike.every((k) => num(k, -1e3, 1e3) !== null) ? (x.bike as [number, number]) : undefined;
  const kind = MOVES.find((m) => m.id === x.move?.kind)?.id ?? "static";
  return { lens, camPos, lookAt, bike, bikeYaw: num(x.bikeYaw, -720, 720) ?? 0, bikeLift: num(x.bikeLift, 0, 3) ?? 0, bikeGround: num(x.bikeGround, 0, 3) ?? 0, bikePitch: num(x.bikePitch, -90, 90) ?? 0, bikeRoll: num(x.bikeRoll, -180, 180) ?? 0, figure: Boolean(x.figure), figures: cleanFigures(x.figures), aspect: 9 / 16, source: typeof x.source === "string" ? x.source.slice(0, 120) : "", move: { kind, amount: num(x.move?.amount, 0, 1) ?? 0 } };
}

/** 没有产品照时用的 3 张模型参考图（浏览器 3D 渲染）。角度沿用原 Blender 约定：azimuth 0° = 相机在模型 +z 方向 */
export const PRODUCT_REF_VIEWS = [
  { name: "ref-front34", azimuth_deg: -38, elevation_deg: 8 },
  { name: "ref-side", azimuth_deg: 0, elevation_deg: 4 },
  { name: "ref-back34", azimuth_deg: 140, elevation_deg: 12 },
] as const;

type CamDir = { camPos: number[]; lookAt: number[] };
export const SCENE_REF_SAME =
  "is the approved reference photo of this location with nobody in it, taken from about this shot's direction: the house, yard, room and furniture in this shot belong to this same place. Match its architecture, materials, colors and lighting; which parts show depends on the camera in Image 1.";
export const SCENE_REF_OTHER =
  "is the approved reference photo of this location with nobody in it, taken from a different direction than this shot: copy only its architecture, materials, colors and lighting. Never copy its viewpoint or its left-right arrangement: where the house, garage, driveway, lawn and trees sit on the left or right comes only from Image 1. Never mirror Image 1 to match this photo.";
/** 场地照片和这一镜朝向差 60° 以内才让出图照它的左右布局；不知道它从哪拍（旧图）就只照材质 */
export function sceneRefText(ref: CamDir | null | undefined, cam: CamDir | null | undefined): string {
  if (!ref || !cam) return SCENE_REF_OTHER;
  const yaw = (c: CamDir) => Math.atan2(c.lookAt[1] - c.camPos[1], c.lookAt[0] - c.camPos[0]);
  let d = (Math.abs(yaw(ref) - yaw(cam)) * 180) / Math.PI;
  if (d > 180) d = 360 - d;
  return d <= 60 ? SCENE_REF_SAME : SCENE_REF_OTHER;
}

export const sceneLayoutTxt = (outdoor: boolean) =>
  outdoor
    ? "Image 1 is a rough 3D blocking of this same place seen from this photo's camera: keep its viewpoint and exactly its left-right arrangement of the house, garage door, driveway, lawns, trees and furniture; turn the simple shapes into real ones (a green ball on a trunk is an ordinary leafy tree, a box is a house or furniture). Leave out the mannequins and the small product in it completely."
    : "Image 1 is a rough 3D blocking of this same room seen from this photo's camera: keep its viewpoint and exactly its left-right arrangement of the walls, window, door and furniture; turn the simple shapes into real ones (a box is a piece of furniture). Leave out the mannequins and the small product in it completely.";
