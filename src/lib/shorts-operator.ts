// 拍摄者（拿手机的人）：先定姿态，再按 3D 机位算出画面里露出身体的哪些部分。网页 3D、提示词、文字检查共用。
import type { SetLayout } from "@/lib/production-repo";

export type OpPose = "stand" | "crouch" | "sit";

/** camH = 选姿态时给的默认机位高度；lo–hi = 这个姿态拿手机的合理高度；back = 手机在身体前方多远 */
export const OP_POSES: { id: OpPose; label: string; en: string; camH: number; lo: number; hi: number; back: number }[] = [
  { id: "stand", label: "站着", en: "standing upright", camH: 1.35, lo: 1.2, hi: 1.85, back: 0.3 },
  { id: "crouch", label: "蹲着", en: "crouching down", camH: 0.75, lo: 0.3, hi: 1.0, back: 0.3 },
  { id: "sit", label: "坐在地上（只限室内）", en: "sitting on the ground with legs stretched out in front", camH: 0.6, lo: 0.3, hi: 0.85, back: 0.35 },
];

export type HandAct = "point" | "wave" | "reach";
export const HAND_ACTS: { id: HandAct; label: string; en: string }[] = [
  { id: "point", label: "指向孩子", en: "pointing toward the kid with a relaxed index finger, other fingers loosely curled" },
  { id: "wave", label: "挥手", en: "giving a small, loose wave" },
  { id: "reach", label: "伸手去扶", en: "reaching low toward the kid, palm facing down, fingers relaxed and slightly curled, as if about to steady the kid" },
];
export const actOf = (a: HandAct | null) => HAND_ACTS.find((x) => x.id === a) ?? null;

export interface OpSpec {
  pose: OpPose;
  /** 空着的那只手入镜 */
  hand: boolean;
  /** 空着的手做什么；勾了手就必须选（null = 还没选） */
  act: HandAct | null;
  /** 哪只手拿手机：R = 右手拿（空着的是左手，从画面左下角进） */
  phone: "R" | "L";
  shadow: boolean;
  /** 自己写的描述（旧数据或特殊情况），有值时不自动算 */
  custom?: string;
}

/** 存储格式："stand" / "crouch+hand" / "sit+hand+shadow"；旧值 ""、feet、hand、shadow 都按站着处理 */
/** 拿手机的人没选姿势（自动）：按 3D 机位高度定站着 / 蹲着 / 坐在地上 */
/** 室外没人坐在地上拍：机位低就蹲着、手机拿低 */
export const autoPose = (camH: number, outdoor = false): OpPose => (camH >= 1.2 ? "stand" : camH >= 0.5 || outdoor ? "crouch" : "sit");
export const outdoorOk = (o: OpSpec, outdoor: boolean): OpSpec => (outdoor && !o.custom && o.pose === "sit" ? { ...o, pose: "crouch" } : o);
export const parseOpAt = (op: string | undefined, camH: number | undefined, outdoor = false): OpSpec =>
  outdoorOk(!(op ?? "").trim() && camH !== undefined ? { ...parseOp(op), pose: autoPose(camH, outdoor) } : parseOp(op), outdoor);

export function parseOp(op: string | undefined): OpSpec {
  const v = (op ?? "").trim();
  const base: OpSpec = { pose: "stand", hand: false, act: null, phone: "R", shadow: false };
  if (!v || v === "feet") return base;
  if (v === "hand") return { ...base, hand: true };
  if (v === "shadow") return { ...base, shadow: true };
  const [p, ...rest] = v.split("+");
  const ok = (x: string) => x === "hand" || x === "shadow" || x === "phoneL" || /^hand=(point|wave|reach)$/.test(x);
  if (!OP_POSES.some((x) => x.id === p) || !rest.every(ok)) return { ...base, custom: v };
  const h = rest.find((x) => x.startsWith("hand"));
  return { pose: p as OpPose, hand: Boolean(h), act: (h?.split("=")[1] as HandAct | undefined) ?? null, phone: rest.includes("phoneL") ? "L" : "R", shadow: rest.includes("shadow") };
}

export const opString = (o: OpSpec) =>
  o.custom ?? [o.pose, o.hand ? (o.act ? `hand=${o.act}` : "hand") : "", o.shadow ? "shadow" : "", o.hand && o.phone === "L" ? "phoneL" : ""].filter(Boolean).join("+");
/** 空着的手：右手拿手机 → 左手从画面左下角进 */
export const freeHand = (o: OpSpec) => (o.phone === "R" ? { side: "left" as const, zh: "左手", other: "right" } : { side: "right" as const, zh: "右手", other: "left" });
export const FILMER_HAND_MAX_PERCENT = 15;
export const isOversizedFilmerHand = (issue: string) => issue.startsWith("拍摄者的手：") && issue.includes("手太大");
const HAND_SIZE_RULE = `Keep the full visible filming hand, from fingertip to crop, about 10–12% of frame width, never over ${FILMER_HAND_MAX_PERCENT}%, even if a reference image shows it larger.`;
export const SELFIE_HAND_RULE = `Keep the phone-holding hand and arm outside the picture. Any scripted gesture by the free hand stays at body depth, away from the lens, and never crosses the product's silhouette. ${HAND_SIZE_RULE} For pointing, extend only the index finger; never substitute an open palm.`;
/** 会画进 3D 构图的部分（姿态、空着的手）；变了构图要重新保存 */
/** 勾了空着的手但没选动作 */
export const opMissing = (op: string | undefined) => {
  const o = parseOp(op);
  return !o.custom && o.hand && !o.act ? "空着的手入镜：还没选动作（必填）" : "";
};
export const opCompKey = (o: OpSpec) => [o.custom ? "custom" : o.pose, o.hand ? `${o.phone}${o.act}` : ""].join("|");
/** 分镜里写了拍摄者自己的手入镜（POV 伸手 / 镜头前的手），才把空着的手画进画面 */
const WANTS_HAND = /拍摄者|拿手机的人|镜头外|画面外|(?:镜头|画面)(?:前|下方|边缘|下角)[^，。]{0,6}手|伸出[^，。]{0,4}手|pov[^，。]{0,6}手|own hand|filmer'?s hand/i;
const CLOSE_UP = /特写|近景|close/i;
/** 空着的手入镜：特写里会盖住半个画面。返回要告诉用户的话，没问题返回空 */
export function opHandIssue(s: { camera?: string; description?: string; operator?: string }): string {
  const o = parseOp(s.operator);
  if (o.custom || !o.hand) return "";
  return CLOSE_UP.test(s.camera ?? "") ? "特写里拍摄者的手入镜，会盖住画面" : "";
}
/** 去掉空着的手，其他（姿态、影子）不变 */
export const opNoHand = (op: string | undefined) => opString({ ...parseOp(op), hand: false, act: null });

/** 正文镜头默认露一点拍摄者，像家长随手拍：低机位就蹲着；有孩子的镜头隔一镜挥手 / 伸手（分镜写了手也伸），特写不伸手（会盖住画面）；户外只拍产品的镜头露影子 */
export function defaultOperator(s: { camera?: string; description?: string }, i: number): string {
  const t = `${s.camera ?? ""} ${s.description ?? ""}`.toLowerCase();
  // 拍的人蹲不蹲只看机位栏（画面里「Ryan 蹲在旁边」是出镜的人蹲）
  const pose = /低机位|低角度|地面|蹲|low angle|floor/i.test(s.camera ?? "") ? "crouch" : "stand";
  const kid = /孩子|女儿|儿子|宝宝|小孩|child|kid|toddler|boy|girl/.test(t);
  const out = /户外|室外|车道|院子|后院|公园|人行道|outdoor|driveway|yard|park|sidewalk/.test(t);
  if (!CLOSE_UP.test(s.camera ?? "") && ((kid && i % 2 === 1) || WANTS_HAND.test(t))) return `${pose}+hand=${i % 4 === 1 ? "wave" : "reach"}`;
  if (!kid && out) return `${pose}+shadow`;
  return pose;
}
export const poseOf = (p: OpPose) => OP_POSES.find((x) => x.id === p) ?? OP_POSES[0];

export function describeOp(op: string | undefined): string {
  const o = parseOp(op);
  if (o.custom) return `自己写：${o.custom.slice(0, 20)}`;
  return [poseOf(o.pose).label, o.hand ? `${freeHand(o).zh}入镜·${actOf(o.act)?.label ?? "未选动作"}` : "", o.shadow ? "影子" : ""].filter(Boolean).join(" + ");
}

type V3 = [number, number, number];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => mul(a, 1 / (Math.hypot(...a) || 1));
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mid = (a: V3, b: V3): V3 => mul(add(a, b), 0.5);

// 和 scene-mesh 的大人人偶（1.75 m）同一套尺寸和预设姿态；本地坐标 x 左、y 上、z 前
const H = 1.75;
const THIGH = 0.235 * H;
const SHIN = 0.225 * H;
const ANKLE = 0.045 * H;
const HIP_W = 0.06 * H;
const TOE = 0.18;
const LEGS: Record<OpPose, { hip: V3; foot: V3 }> = {
  stand: { hip: [0, 0.875, 0], foot: [0.1155, ANKLE, 0.035] },
  crouch: { hip: [0, 0.4725, -0.175], foot: [0.147, ANKLE, 0.14] },
  sit: { hip: [0, 0.105, 0], foot: [0.175, ANKLE, 0.7] },
};
/** 3D 人偶的手放到身体两侧偏后，免得在画面里多出两只手（拿手机的那只在镜头后面） */
export const OP_HANDS: Record<OpPose, { handL: V3; handR: V3 } | null> = {
  stand: null,
  crouch: { handL: [0.25, 0.6, -0.1], handR: [-0.25, 0.6, -0.1] },
  sit: { handL: [0.25, 0.25, -0.15], handR: [-0.25, 0.25, -0.15] },
};

function kneeOf(hip: V3, ank: V3): V3 {
  const ac = sub(ank, hip);
  const len = Math.hypot(...ac) || 1e-4;
  const dist = Math.max(1e-4, Math.min(len, THIGH + SHIN - 1e-4));
  const dir = mul(ac, 1 / len);
  const x = (THIGH * THIGH - SHIN * SHIN + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, THIGH * THIGH - x * x));
  const hint: V3 = [0, 0.4, 1];
  const perp = norm(sub(hint, mul(dir, dot(hint, dir))));
  return add(add(hip, mul(dir, x)), mul(perp, h));
}

/** 拍摄者身体原点（两脚之间的地面，地图坐标）和面朝方向：手机在身体前方 back 米 */
export function operatorOrigin(pose: OpPose, l: SetLayout): { x: number; y: number; heading: number } {
  const fx = l.lookAt[0] - l.camPos[0];
  const fy = l.lookAt[1] - l.camPos[1];
  const n = Math.hypot(fx, fy);
  const F = n > 1e-6 ? [fx / n, fy / n] : [0, 1];
  const back = poseOf(pose).back;
  return { x: l.camPos[0] - back * F[0], y: l.camPos[1] - back * F[1], heading: (Math.atan2(F[0], F[1]) * 180) / Math.PI };
}

export type OpPart = "toe" | "shin" | "knee" | "thigh";
export const PART_LABEL: Record<OpPart, string> = { toe: "鞋尖", shin: "小腿", knee: "膝盖", thigh: "大腿" };
const PART_EN: Record<OpPart, string> = { toe: "the toe ends of their cozy slippers", shin: "their shins", knee: "their knees", thigh: "their thighs and lap" };

/** 按姿态 + 机位算拍摄者露出哪些部位、在画面哪里 */
export function operatorView(pose: OpPose, l: SetLayout): { parts: OpPart[]; zh: string; en: string } {
  const o = operatorOrigin(pose, l);
  const hd = (o.heading * Math.PI) / 180;
  const F = [Math.sin(hd), Math.cos(hd)];
  const L = [-F[1], F[0]];
  const world = (p: V3): V3 => [o.x + p[2] * F[0] + p[0] * L[0], o.y + p[2] * F[1] + p[0] * L[1], p[1]];
  const C = l.camPos as V3;
  const f = norm(sub(l.lookAt as V3, C));
  let r = cross(f, [0, 0, 1]);
  if (Math.hypot(...r) < 1e-6) r = [1, 0, 0];
  r = norm(r);
  const u = cross(r, f);
  const tanH = 18 / l.lens;
  const tanV = tanH / (l.aspect || 9 / 16);
  const proj = (p: V3): [number, number] | null => {
    const d = sub(world(p), C);
    const z = dot(d, f);
    if (z < 0.05) return null;
    const nx = dot(d, r) / z / tanH;
    const ny = dot(d, u) / z / tanV;
    return Math.abs(nx) <= 1 && Math.abs(ny) <= 1 ? [nx, ny] : null;
  };
  const g = LEGS[pose];
  const hits: Record<OpPart, [number, number][]> = { toe: [], shin: [], knee: [], thigh: [] };
  for (const sx of [1, -1]) {
    const hip: V3 = [sx * HIP_W, g.hip[1], g.hip[2]];
    const ank: V3 = [sx * g.foot[0], g.foot[1], g.foot[2]];
    const knee = kneeOf(hip, ank);
    const pts: Record<OpPart, V3[]> = { toe: [[ank[0], 0.03, ank[2] + TOE], ank], shin: [mid(knee, ank)], knee: [knee], thigh: [mid(hip, knee)] };
    for (const k of Object.keys(pts) as OpPart[])
      for (const p of pts[k]) {
        const q = proj(p);
        if (q) hits[k].push(q);
      }
  }
  const parts = (Object.keys(hits) as OpPart[]).filter((k) => hits[k].length);
  const all = parts.flatMap((k) => hits[k]);
  const mx = all.reduce((s, q) => s + q[0], 0) / (all.length || 1);
  const side = mx < -0.4 ? "left" : mx > 0.4 ? "right" : "";
  return { parts, zh: side === "left" ? "左下角" : side === "right" ? "右下角" : "下沿", en: side ? `bottom-${side} corner` : "bottom edge" };
}

export const operatorShows = (op: string | undefined, l: SetLayout | null | undefined) => {
  const o = parseOp(op);
  return Boolean(o.custom || o.hand || o.shadow || (l && operatorView(o.pose, l).parts.length));
};

/** 写进首帧 / 视频提示词：姿态 + 按机位算出来露什么、不露什么 */
export function operatorPrompt(op: string | undefined, l?: SetLayout | null, who?: string, frame = false, outdoor = false): string {
  const t = opPromptOf(parseOpAt(op, l?.camPos[2], outdoor), l, who, frame);
  return outdoor ? t.replace(/cozy slippers/g, "sneakers") : t;
}

function opPromptOf(o: OpSpec, l: SetLayout | null | undefined, who: string | undefined, frame: boolean): string {
  // 首帧（一张图）：拍的人身体不在画面里时，只写露出来的那只手；「整段视频」的句子不写
  if (frame && !o.custom && l && !o.shadow && !operatorView(o.pose, l).parts.length) {
    if (!o.hand) return "The person filming is behind the phone and not in the image: no body parts, no phone, no face.";
    const fh = freeHand(o);
    const action = freeHandAction(o.act, true);
    return `Only the free ${fh.side} hand of the person filming${who ? ` (${who})` : ""} shows: it enters from the bottom-${fh.side} corner of the frame${action ? `, ${action}` : ""}. ${freeHandAppearance(fh.side, false)} Never cover the product or anyone's face. No other part of them, no phone and no face in the image.`;
  }
  const bits: string[] = who ? [`The person holding the phone and filming is ${who}; only the parts described below can show.`] : [];
  if (o.custom) bits.push(`The person filming with the phone is partly visible: ${o.custom}. If their free hand appears, crop it at the palm at the lower edge and keep it outside every person and product silhouette. ${HAND_SIZE_RULE} For pointing, extend only the index finger; never substitute an open palm.`);
  else {
    const p = poseOf(o.pose);
    const v = l ? operatorView(o.pose, l) : null;
    if (v?.parts.length) {
      const hidden = (Object.keys(PART_EN) as OpPart[]).filter((k) => !v.parts.includes(k));
      bits.push(`The person filming is ${p.en}; from this exact camera angle only ${v.parts.map((k) => PART_EN[k]).join(", ")} show at the ${v.en} of the frame, ${who ? "in the clothes described above" : "in home clothes"}, exactly where the 3D blocking shows them.`);
      if (hidden.length) bits.push(`Do not show ${hidden.map((k) => PART_EN[k]).join(", ")}.`);
    } else if (v) bits.push(`The person filming is ${p.en} behind the camera; from this camera angle none of their body is in frame: no feet, slippers, legs or knees.`);
    else bits.push(`The person filming is ${p.en} behind the camera.`);
  }
  if (o.hand) {
    const fh = freeHand(o);
    const action = freeHandAction(o.act, frame);
    const motion = frame ? "" : ` ${freeHandMotion(o.act, fh.side)} It keeps moving gently through the whole clip and never freezes in place; it never gets bigger, never moves toward the lens, and never covers the product or anyone's face or body.`;
    bits.push(`Their free ${fh.side} hand (their ${fh.other} hand holds the phone) enters from the bottom-${fh.side} corner of the frame${action ? `, ${action}` : ""}. ${freeHandAppearance(fh.side, !frame)}${motion}`);
  }
  if (o.shadow) bits.push("Their soft shadow falls on the ground in the foreground; it is the only shadow from behind the camera: no second person's shadow appears.");
  bits.push("We see the scene directly, exactly as the lens sees it: no device, screen, viewfinder or camera interface anywhere in the image; at most one of their empty hands can appear. Never show the filming person's face. They stay behind the camera for the whole clip and never walk into the frame.");
  return bits.join(" ");
}

function freeHandAppearance(side: "left" | "right", video: boolean): string {
  return `Use the 3D hand's small apparent size and corner placement. ${HAND_SIZE_RULE} Draw a real adult hand, held away from the lens, softly focused${video ? " with slight motion blur" : ""}, with natural skin, knuckles and nails. Exactly five digits (one thumb and four fingers); cropping or curling can hide digits. Only fingers and part of the palm show, cropped at the bottom-${side} corner, with no wrist or sleeve. Leave visible space between its fingertips and the outlines of the product and people.`;
}

function freeHandAction(act: HandAct | null, frame: boolean): string {
  if (act === "point") return "pointing at the child with only the index finger extended, all other fingers curled, never an open palm";
  return frame && act === "wave" ? "caught mid-wave, open relaxed hand" : act ? actOf(act)!.en : "";
}

function freeHandMotion(act: HandAct | null, side: "left" | "right"): string {
  if (act === "wave") return `It waves naturally from the wrist only: the elbow and forearm stay below the frame and do not move; the open relaxed hand rocks side to side 2–3 times at a normal, unhurried speed (about two swings per second), fingers loose and slightly apart, then lowers a little. The hand stays in the bottom-${side} corner the whole time: it never rises above the bottom third of the frame.`;
  if (act === "point") return `The index finger points with a small natural bob toward the kid, then the hand relaxes; it stays in the bottom-${side} corner, in the bottom third of the frame.`;
  return `It reaches low toward the kid, palm down, sliding a little toward the kid along the bottom of the frame, then eases back; it stays in the bottom third of the frame.`;
}
