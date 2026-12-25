// 按 3D 摆位自动写出“画面里有什么、在哪里、什么姿态”。每次保存 3D 都会变，提示词以这段为准。
import type { SetLayout } from "@/lib/production-repo";
import { figureDims, figuresOf, handReach, presetPose, rideOf, type FigureSpec, type P3, type ProductRig } from "@/lib/figures";
import { facingText } from "@/lib/shorts-set";
import { noviceStagePose } from "@/lib/novice-contact";
import { HOLD_OPTIONS, holdHasContact } from "@/lib/novice-holds";

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const n = Math.hypot(...a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** 世界点 → 画面坐标（nx 左 -1 右 1，ny 下 -1 上 1，z = 离镜头深度） */
function projector(l: SetLayout) {
  const C = l.camPos as V3;
  const f = norm(sub(l.lookAt as V3, C));
  let r = cross(f, [0, 0, 1]);
  if (Math.hypot(...r) < 1e-6) r = [1, 0, 0];
  r = norm(r);
  const u = cross(r, f);
  const tanH = 18 / l.lens;
  const tanV = tanH / (l.aspect || 9 / 16);
  return (p: V3) => {
    const d = sub(p, C);
    const z = dot(d, f);
    return { nx: z > 0.05 ? dot(d, r) / z / tanH : NaN, ny: z > 0.05 ? dot(d, u) / z / tanV : NaN, z };
  };
}

/** 场地物件在这一镜里看不看得到：返回画面横向位置和最近深度；看不到返回 null */
export function itemSight(l: SetLayout) {
  const proj = projector(l);
  const G = [-0.5, -0.25, 0, 0.25, 0.5];
  return (i: { x: number; y: number; z: number; w: number; d: number; h: number; yaw: number }) => {
    const a = (i.yaw * Math.PI) / 180;
    const c = Math.cos(a);
    const s = Math.sin(a);
    let n = 0;
    let sx = 0;
    let zmin = Infinity;
    for (const u of G)
      for (const v of G)
        for (const t of [0, 0.5, 1]) {
          const lx = u * i.w;
          const ly = v * i.d;
          const p = proj([i.x + lx * c - ly * s, i.y + lx * s + ly * c, i.z + t * i.h]);
          if (p.z > 0.05 && Math.abs(p.nx) <= 1 && Math.abs(p.ny) <= 1) {
            n++;
            sx += p.nx;
            zmin = Math.min(zmin, p.z);
          }
        }
    return n ? { nx: sx / n, z: zmin } : null;
  };
}

/** 产品姿态：平放 / 抬起 / 侧倒 / 斜靠 / 车头抬起 */
function poseOfProduct(l: SetLayout): string {
  const lift = (l.bikeLift ?? 0) - (l.bikeGround ?? 0);
  const pitch = l.bikePitch ?? 0;
  const roll = l.bikeRoll ?? 0;
  const bits: string[] = [];
  if (Math.abs(roll) >= 135) bits.push("lies upside down on the ground, wheels in the air");
  else if (Math.abs(roll) >= 60) bits.push(`lies tipped over on its ${roll > 0 ? "left" : "right"} side on the ground`);
  else if (Math.abs(roll) >= 8) bits.push(`leans over about ${Math.round(Math.abs(roll))}° to its ${roll > 0 ? "left" : "right"} side (resting against something)`);
  if (Math.abs(pitch) >= 60) bits.push(`stands up almost vertically on its ${pitch > 0 ? "rear" : "front"} end`);
  else if (Math.abs(pitch) >= 8) bits.push(`with its front end ${pitch > 0 ? "raised" : "tipped down"} about ${Math.round(Math.abs(pitch))}°`);
  if (lift >= 0.08) bits.push(`lifted about ${lift.toFixed(1)} m off the ground (held or resting on something)`);
  return bits.length ? bits.join(", ") + "," : "stands upright on its wheels on the ground";
}

const hPos = (nx: number) => (nx < -0.33 ? "left third" : nx > 0.33 ? "right third" : "center");
const vPos = (ny: number) => (ny < -0.33 ? "lower part" : ny > 0.33 ? "upper part" : "middle");
const POSE_EN: Record<string, string> = {
  stand: "standing",
  crouch: "crouching down",
  ride: "sitting on the product's seat, riding it, hands on the grips",
  sit: "sitting on the ground",
  hold: "standing with both hands reaching forward",
  reach: "reaching one hand forward (an open, empty-handed gesture, not handing anything over)",
  point: "pointing forward and slightly down with one index finger",
  carry: "standing with one hand holding the product off the ground by its frame, the product hanging at their side",
  hug: "standing with both arms holding the product up in front of their chest",
};

/** 这个人在做什么：用户写的动作为准；手脚拖过但没写动作，就照 3D 人偶的样子，不用姿态名 */
/** 骑车时脚在哪：量过脚踏高度（三轮车）= 踩脚踏，否则（平衡车）= 踩地 */
/** 三轮车左右脚踏在同一根曲柄两头，差 180° */
export const PEDAL_RULE = "the two pedals sit at opposite ends of the crank, 180° apart (one forward and one back, or one up and one down), never both at the same spot; seen from straight in front or behind, both pedals at the same height left and right is normal";
export const STEER_RULE = "The handlebar and the front wheel are one rigid piece: whenever the handlebar turns, the front fork, the front wheel and anything on it (such as pedals on the front hub) turn with it by the same angle; the rear wheels never steer.";
export const PEDAL_MOTION = "When the rider pedals, the two feet go round with the pedals in opposite directions: one goes up while the other goes down.";
const rideFeet = (rig: ProductRig | null | undefined) => (rig?.footY !== undefined ? "both feet on the pedals, one up and forward, one down and back" : "feet on the ground");

/** 静止画面只画动作的第一刻：去掉「then …」之后的部分和转 / 晃车把这类来回的动作（不然首帧会画出拧歪的车把） */
const BACK_AND_FORTH = /^(?:\w+ly\s+)?(?:turn|twist|wiggl|rock|swing|shak|steer|jiggl)/i;
export function stillMoment(t: string): string {
  const first = t.split(/,?\s*(?:and\s+)?then\b|;/i)[0];
  const keep = first.split(/,\s*/).filter((c, i) => i === 0 || !BACK_AND_FORTH.test(c));
  return keep.join(", ").trim() || t;
}

function doing(f: FigureSpec, l: SetLayout, rig?: ProductRig | null, still = false): string {
  const ride = f.onProduct && !!l.bike;
  if (f.actionEn) return `${ride ? `sitting on the product's seat with ${rideFeet(rig)}, ` : ""}${(still ? stillMoment(f.actionEn) : f.actionEn).replace(/[.\s]+$/, "")}`;
  if (f.custom) return ride ? "sitting on the product's seat, posed exactly like this person's mannequin in the 3D blocking render" : "posed exactly like this person's mannequin in the 3D blocking render";
  if (ride) return `${POSE_EN.ride}, ${rideFeet(rig)}`;
  return POSE_EN[effPose(f)] ?? f.pose;
}

/** 不在产品上时，“骑”姿态在 3D 里按站着摆（和 Set3D 一致） */
const effPose = (f: FigureSpec) => (f.pose === "ride" ? "stand" : f.pose);
const jointsOf = (f: FigureSpec, rig: ProductRig | null | undefined) => ({ ...presetPose(f.kind, effPose(f), rig ? rideOf(rig) : undefined, f.h), ...f.custom });

/** 人偶本地点（+z 朝前，+x 人偶左边，y 向上）→ three.js 坐标；和 Set3D 摆人偶的方式一致 */
function toThree(f: Pick<FigureSpec, "onProduct" | "dx" | "dy" | "yaw" | "lift">, l: SetLayout, rig: ProductRig, p: P3): V3 {
  const yawR = ((l.bikeYaw ?? 0) * Math.PI) / 180;
  const bx = l.bike?.[0] ?? 0;
  const by = l.bike?.[1] ?? 0;
  const ride = f.onProduct && !!l.bike;
  const th = ride ? yawR + Math.PI : Math.PI - (f.yaw * Math.PI) / 180;
  const px = ride ? bx + Math.sin(yawR) * rig.seatBack : bx + f.dx;
  const pz = ride ? -by + Math.cos(yawR) * rig.seatBack : -(by + f.dy);
  const c = Math.cos(th);
  const s = Math.sin(th);
  return [p[0] * c + p[2] * s + px, p[1] + (ride ? 0 : (f.lift ?? 0)), -p[0] * s + p[2] * c + pz];
}

/** 车把在这一镜画面里的位置（0–1，左上为 0）：两个握把和横杆正中间（T 形车把立管接在这里） */
export function handlebarOnScreen(l: SetLayout, rig: ProductRig): { a: [number, number]; b: [number, number]; mid: [number, number] } | null {
  if (!l.bike) return null;
  const r = rideOf(rig);
  const onSeat = { onProduct: true, dx: 0, dy: 0, yaw: 0 };
  const proj = projector(l);
  const at = (x: number): [number, number] | null => {
    const t = toThree(onSeat, l, rig, [x, r.gripY, r.gripZ]);
    const q = proj([t[0], -t[2], t[1] + (l.bikeLift ?? 0)]);
    return Number.isFinite(q.nx) && Number.isFinite(q.ny) ? [(q.nx + 1) / 2, (1 - q.ny) / 2] : null;
  };
  const a = at(r.gripX);
  const b = at(-r.gripX);
  const mid = at(0);
  return a && b && mid ? { a, b, mid } : null;
}

/** 两只手各碰到产品哪里（3D 里离接触点 12 cm 以内）：grip = 车把握把，seat = 座椅 */
export function handContacts(f: FigureSpec, l: SetLayout, rig: ProductRig | null | undefined): ("grip" | "seat" | "back" | null)[] {
  if (!rig || !l.bike || f.onProduct) return [null, null];
  const r = rideOf(rig);
  const onSeat = { onProduct: true, dx: 0, dy: 0, yaw: 0 };
  const grips = [toThree(onSeat, l, rig, [r.gripX, r.gripY, r.gripZ]), toThree(onSeat, l, rig, [-r.gripX, r.gripY, r.gripZ])];
  const seat = toThree(onSeat, l, rig, [0, r.seatY, 0]);
  // 推车：手放在靠背后面（和 pushFromBehind 摆的位置一致）
  const back = toThree(onSeat, l, rig, [0, rig.seatY + 0.15, -0.08]);
  const near = (a: V3, b: V3) => Math.hypot(...sub(a, b)) < 0.12;
  const j = jointsOf(f, rig);
  // 只看拖过的手：预设姿态的手垂在身边，离座椅近只是巧合，不算“碰到”
  return (["handL", "handR"] as const).map((k) => {
    if (!f.custom?.[k]) return null;
    const w = toThree(f, l, rig, j[k]);
    return grips.some((g) => near(w, g)) && handReach(f, k, r) >= 0 ? "grip" : near(w, seat) ? "seat" : Math.hypot(...sub(w, back)) < 0.18 ? "back" : null;
  });
}

/** 身体和地面 / 产品的关系：3D 事实写成固定句子，不写的话生图模型会按最常见的画法补（比如扶车把就画成骑车） */
function bodyFacts(f: FigureSpec, l: SetLayout, rig: ProductRig | null | undefined): string {
  if (f.onProduct && l.bike) return "";
  const pose = effPose(f);
  const j = jointsOf(f, rig);
  const lift = figureDims(f.kind, f.h).ankle + 0.08;
  const up = [j.footL, j.footR].filter((q) => q[1] + (f.lift ?? 0) > lift).length;
  // 站着却把手伸到很低的地方（比如扶矮靠背）：写明弯腰，不然生图会让人站直、给车加一根推杆够手
  const H = figureDims(f.kind, f.h).H;
  const low = !!rig && !!l.bike && (["handL", "handR"] as const).some((k) => f.custom?.[k] && toThree(f, l, rig, j[k])[1] < 0.42 * H);
  const base = pose === "sit" ? (f.lift ? "sitting above the ground" : "sitting on the ground") : pose === "crouch" ? "crouching" : low ? "bending down (knees bent)" : "standing";
  const feet = pose === "sit" ? "" : up === 0 ? " with both feet on the ground" : up === 1 ? " with one foot lifted off the ground" : " with both feet off the ground";
  const hands = handContacts(f, l, rig);
  const g = hands.filter((h) => h === "grip").length;
  const touch = g === 2 ? "both hands on the end grips of the handlebar, not the bar between" : g === 1 ? "one hand on an end grip of the handlebar" : hands.includes("back") ? `${hands.every((h) => h === "back") ? "both hands" : "one hand"} on the low seat back, pushing it (hands off the handlebar and rider)` : hands.includes("seat") ? "one hand on the product's seat" : "";
  return [base + feet, touch].filter(Boolean).join(", ");
}

function figPos(f: FigureSpec, l: SetLayout): [number, number] {
  const bx = l.bike?.[0] ?? 0;
  const by = l.bike?.[1] ?? 0;
  return f.onProduct && l.bike ? [bx, by] : [bx + f.dx, by + f.dy];
}

const figureBase = (f: FigureSpec, l: SetLayout) => f.onProduct && l.bike ? (l.bikeLift ?? 0) : (f.lift ?? 0);

const productSide = (person: { nx: number; z: number }, product: { nx: number; z: number }) =>
  person.nx < product.nx - 0.08 ? "left" : person.nx > product.nx + 0.08 ? "right" : person.z < product.z ? "front" : "behind";

export function stagedCastSummary(l: SetLayout | null | undefined, nameOf: (id: string | undefined) => string | undefined, rig?: ProductRig | null) {
  if (!l) return "";
  const proj = projector(l);
  const product = l.bike ? proj([...l.bike, 0.3]) : null;
  const locations = { left: "产品左侧", right: "产品右侧", front: "产品前方", behind: "产品后方" };
  return figuresOf(l).filter((f) => figureInFrame(f, l)).map((f) => {
    const name = nameOf(f.memberId) ?? (f.kind === "adult" ? "成人" : "孩子");
    const side = product && locations[productSide(proj([...figPos(f, l), figureBase(f, l)]), product)];
    const pose = f.pose === "crouch" ? "蹲" : f.pose === "sit" ? "坐" : "站";
    const hands = handContacts(f, l, rig);
    const contact = hands.includes("grip") ? (hands.every((h) => h === "grip") ? "双手扶车把" : "单手扶车把")
      : hands.includes("seat") ? "扶车座" : hands.includes("back") ? "扶座椅靠背" : "";
    const hold = f.bikeHold && rig && holdHasContact(f, noviceStagePose(l), rig) ? HOLD_OPTIONS[f.bikeHold].label : "";
    const action = f.onProduct && l.bike ? "骑车" : [side ? `${pose}在${side}` : `${pose}在画面中`, hold || f.action || contact].filter(Boolean).join("，");
    return `${name}（${action}）`;
  }).join(" · ");
}

/** 面朝：相对镜头（北 = 0°）；骑在产品上的跟车头 */
function facingWord(f: FigureSpec, l: SetLayout): string {
  // 骑车的人跟车头：车头方向 (-sin, cos) 换成和人偶 yaw 一样的“北 = 0°、顺时针”
  const yaw = f.onProduct && l.bike ? -(l.bikeYaw ?? 0) : f.yaw;
  const camYaw = (Math.atan2(l.lookAt[0] - l.camPos[0], l.lookAt[1] - l.camPos[1]) * 180) / Math.PI;
  const d = (((yaw - camYaw) % 360) + 540) % 360 - 180; // 0 = 背对镜头，±180 = 面向镜头
  const a = Math.abs(d);
  if (a > 135) return "facing the camera";
  if (a < 45) return "with their back to the camera";
  return d > 0 ? "turned toward frame right" : "turned toward frame left";
}

/** 人偶有没有进画面：脚或头在画面横向范围内 */
export function figureInFrame(f: FigureSpec, l: SetLayout): boolean {
  const proj = projector(l);
  const [x, y] = figPos(f, l);
  const z = figureBase(f, l);
  const head = proj([x, y, z + figureDims(f.kind, f.h).H * 0.9]);
  const feet = proj([x, y, z]);
  return Number.isFinite(feet.nx) && (Math.abs(feet.nx) <= 1.1 || Math.abs(head.nx) <= 1.1);
}

/** 3D 摆位描述（英文，写进首帧提示词） */
export function blockingText(l: SetLayout | null | undefined, rig?: ProductRig | null, still = false, nameOf?: (id: string | undefined) => string | undefined): string {
  if (!l) return "";
  const proj = projector(l);
  const out: string[] = [];
  if (l.bike) {
    const base = proj([l.bike[0], l.bike[1], 0]);
    const top = proj([l.bike[0], l.bike[1], 0.6]);
    const mid = proj([l.bike[0], l.bike[1], 0.3]);
    const size = Number.isFinite(base.ny) && Number.isFinite(top.ny) ? Math.abs(top.ny - base.ny) / 2 : NaN;
    const sz = !Number.isFinite(size) ? "" : size > 0.45 ? ", filling a large part of the frame" : size > 0.2 ? ", medium size in the frame" : ", small in the frame";
    out.push(
      Number.isFinite(mid.nx) && Math.abs(mid.nx) <= 1.1 && Math.abs(mid.ny) <= 1.1
        ? `The product ${poseOfProduct(l)} in the ${vPos(mid.ny)} ${hPos(mid.nx)} of the frame, about ${mid.z.toFixed(1)} m from the camera${sz}; ${facingText(l).replace(/^[^:]*:\s*/, "").replace(/\.$/, "")}.`
        : "The product is outside the frame in this shot.",
    );
  }
  const figs = figuresOf(l);
  const productLine = nameOf ? out.pop() : undefined;
  const hands: number[] = [];
  if (!figs.length) out.push("No people are in the frame except what is described for the person filming.");
  figs.forEach((f, k) => {
    const [x, y] = figPos(f, l);
    const z = figureBase(f, l);
    const head = proj([x, y, z + figureDims(f.kind, f.h).H * 0.9]);
    const feet = proj([x, y, z]);
    const kind = f.kind === "adult" ? "an adult" : "a small child";
    const name = nameOf?.(f.memberId);
    const who = name ? `${name} (${kind})` : kind;
    const hold = f.bikeHold && rig && holdHasContact(f, noviceStagePose(l), rig) ? HOLD_OPTIONS[f.bikeHold].en : "";
    if (!figureInFrame(f, l)) {
      // 特写里人在画面外、手扶着车：只有手伸进画面，不算画面里的人
      if (handContacts(f, l, rig).some(Boolean)) {
        hands.push(k + 1);
        return void out.push(`Only the hands and forearms of person ${k + 1} (${who}) reach into the frame${hold || f.actionEn ? `, ${hold || f.actionEn}` : ""}; the rest of their body is outside the frame.`);
      }
      return void out.push(`Person ${k + 1} (${who}) is outside the frame.`);
    }
    let rel = "";
    const facts = hold ? "" : bodyFacts(f, l, rig);
    if (l.bike && !(f.onProduct && l.bike)) {
      const pb = proj([l.bike[0], l.bike[1], 0.3]);
      const dist = Math.hypot(x - l.bike[0], y - l.bike[1]);
      const side = { left: "to the left of", right: "to the right of", front: "in front of", behind: "behind" }[productSide(feet, pb)];
      rel = `, ${side} the product, about ${dist.toFixed(1)} m from it`;
      // 离得近（尤其手扶车）时生图模型常画成跨在车上：写死不骑不跨；稍远只提一句，省提示词字数
      const touching = handContacts(f, l, rig).some(Boolean);
      if (dist < 0.8) rel += hold ? ", not riding it" : touching || dist < 0.4 ? ", beside it, not sitting on, riding or straddling it (not between their legs)" : ", not riding it";
      if (dist < 0.8 && rig && (f.custom?.handL || f.custom?.handR) && !touching) rel += ", hands not touching it";
    }
    const cut = head.ny > 1 ? " (head cropped by the top edge)" : feet.ny < -1 ? " (feet cropped by the bottom edge)" : "";
    // 没写动作也没拖手脚时，“standing / sitting on the ground” 已经在 facts 里，不重复
    const plain = !f.actionEn && !f.custom && ["stand", "sit", "crouch"].includes(effPose(f));
    const act = hold || [plain && facts ? "" : doing(f, l, rig, still), facts].filter(Boolean).join(", ");
    out.push(`Person ${k + 1}: ${who}, ${act}, ${facingWord(f, l)}, in the ${hPos(feet.nx)} of the frame, about ${feet.z.toFixed(1)} m from the camera${rel}${cut}${f.custom && !f.actionEn ? "; arms and legs exactly as posed in the 3D blocking" : ""}.`);
  });
  if (still && figs.some((f) => !f.onProduct && handContacts(f, l, rig).includes("grip"))) out.push("Handlebar points straight ahead, square to the front wheel, not turned: its crossbar is parallel to the rear axle and the stem meets it at its middle.");
  const n = figs.filter((f) => figureInFrame(f, l)).length;
  const extra = hands.length ? `, plus only the hands of person ${hands.join(" and ")}` : "";
  if (figs.length) out.push(n ? `Exactly ${n} ${n === 1 ? "person" : "people"} in the frame${extra}, nobody else.` : `Nobody's whole body is in the frame${extra}.`);
  if (productLine) out.push(productLine);
  return out.join(nameOf ? "\n" : " ");
}

/** 摆位指纹：产品 / 人偶 / 机位任何变化都会变（文字过期检查用） */
export function blockingKey(l: SetLayout | null | undefined): string {
  if (!l) return "";
  const r = (n: number) => Math.round(n * 20) / 20;
  return JSON.stringify([l.lens, l.camPos.map(r), l.lookAt.map(r), l.bike?.map(r), Math.round(l.bikeYaw ?? 0), r(l.bikeLift ?? 0), Math.round(l.bikePitch ?? 0), Math.round(l.bikeRoll ?? 0), figuresOf(l).map((f) => [f.kind, f.pose, f.action ?? "", f.onProduct, r(f.dx), r(f.dy), Math.round(f.yaw), f.custom ?? null, ...(f.bikeHold ? [f.bikeHold] : [])])]);
}
