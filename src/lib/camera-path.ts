import { figuresOf, figureDims, KB002_RIG, presetPose, rideOf } from "./figures";
import type { SetLayout, SetMove } from "./production-repo";
import { sampleMotion } from "./scene-motion";

export type CameraPose = Pick<SetLayout, "camPos" | "lookAt" | "lens">;
/** 0–1 of the shot's length. */
export type CameraKey = CameraPose & { time: number };
export type CameraPath = { keys: CameraKey[]; feel: number };
export const MAX_CAMERA_KEYS = 24;
const TAU = Math.PI * 2;
const clamp = (n: number, min = 0, max = 1) => Math.max(min, Math.min(max, n));
type V3 = CameraPose["camPos"];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const map3 = (p: V3, f: (value: number, index: 0 | 1 | 2) => number): V3 => [f(p[0], 0), f(p[1], 1), f(p[2], 2)];
const distance = (a: V3, b: V3) => Math.hypot(...map3(a, (n, i) => n - b[i]));
export const cameraPose = ({ camPos, lookAt, lens }: CameraPose): CameraPose => ({ camPos, lookAt, lens });
export const cameraDuration = (seconds: number) => clamp(seconds || 3, 0.5, 15);
export const CAMERA_EXPORT_FPS = 24;
export const MAX_CAMERA_BATCH = 4 * 1024 * 1024;
export const MAX_CAMERA_UPLOAD = 48 * 1024 * 1024;
export const cameraFrameCount = (seconds: number) => Math.round(cameraDuration(seconds) * CAMERA_EXPORT_FPS);
export const cameraFrameSize = (aspect: number) => {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return { width: even(864 * Math.min(1, aspect)), height: even(864 * Math.min(1, 1 / aspect)) };
};

export function cleanCameraPath(value: unknown): CameraPath | undefined {
  if (!value || typeof value !== "object") return;
  const { keys, feel } = value as Partial<CameraPath>;
  if (!Array.isArray(keys) || !keys.length || keys.length > MAX_CAMERA_KEYS || !Number.isFinite(feel)) return;
  const pos = (v: unknown): v is V3 => Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n) && Math.abs(n) <= 1000);
  if (!keys.every((k) => k && Number.isFinite(k.time) && k.time >= 0 && k.time <= 1 && pos(k.camPos) && pos(k.lookAt) && Number.isFinite(k.lens) && k.lens >= 8 && k.lens <= 400)) return;
  const sorted = keys.map((k) => ({ ...cameraPose(k), time: k.time })).sort((a, b) => a.time - b.time);
  if (sorted.some((k, i) => i > 0 && k.time === sorted[i - 1].time)) return;
  return { keys: sorted, feel: clamp(feel!) };
}

export function restrictSelfie<T extends CameraPose>(pose: T, l: SetLayout, selfie: boolean, time?: number): T {
  if (!selfie) return pose;
  const f = figuresOf(l).find((figure) => figure.id === "self");
  const dims = figureDims(f?.kind ?? "adult", f?.h);
  let anchor = l.camPos;
  if (f) {
    const p = { ...presetPose(f.kind, f.pose === "ride" && !f.onProduct ? "stand" : f.pose, rideOf(KB002_RIG), f.h), ...f.custom };
    const motion = sampleMotion(time === undefined ? undefined : l.sceneMotion?.find((track) => track.target === "figure:self")?.keys, time ?? 0);
    const yaw = (f.yaw + motion.yaw) * Math.PI / 180;
    anchor = [
      (l.bike?.[0] ?? 0) + f.dx + motion.x - p.hip[0] * Math.cos(yaw) + p.hip[2] * Math.sin(yaw),
      (l.bike?.[1] ?? 0) + f.dy + motion.y + p.hip[0] * Math.sin(yaw) + p.hip[2] * Math.cos(yaw),
      p.hip[1] + motion.z + (dims.torso - 0.03 * dims.H) * Math.cos(p.lean),
    ];
  }
  const reach = f ? dims.ua + dims.fa + 0.10 * dims.H : 0.20;
  const d = distance(pose.camPos, anchor);
  if (d <= reach) return pose;
  const camPos = map3(anchor, (n, i) => mix(n, pose.camPos[i], reach / d));
  return { ...pose, camPos, lookAt: map3(pose.lookAt, (n, i) => n + camPos[i] - pose.camPos[i]) };
}

export function cameraPreset(l: SetLayout, move: SetMove = l.move ?? { kind: "static", amount: 0 }, selfie = false): CameraPath {
  const start = cameraPose(l);
  const [cx, cy, cz] = l.camPos;
  const [tx, ty] = l.lookAt;
  const dx = cx - tx;
  const dy = cy - ty;
  const amount = clamp(move.amount);
  const key = (time: number, camPos: V3) => restrictSelfie({ ...start, time, camPos }, l, selfie);
  const end = (camPos: V3) => [key(0, start.camPos), key(1, camPos)];
  let keys: CameraKey[];
  switch (move.kind) {
    case "push": keys = end([cx - dx * 0.6 * amount, cy - dy * 0.6 * amount, cz]); break;
    case "pull": keys = end([cx + dx * amount, cy + dy * amount, cz]); break;
    case "rise": keys = end([cx, cy, cz + 1.5 * amount]); break;
    case "lower": keys = end([cx, cy, Math.max(0.1, cz - 1.5 * amount)]); break;
    case "orbitL":
    case "orbitR":
      keys = Array.from({ length: 5 }, (_, i) => {
        const t = i / 4;
        const a = (move.kind === "orbitL" ? -1 : 1) * 70 * amount * Math.PI / 180 * t;
        return key(t, [tx + dx * Math.cos(a) - dy * Math.sin(a), ty + dx * Math.sin(a) + dy * Math.cos(a), cz]);
      });
      break;
    default: keys = [key(0, start.camPos)];
  }
  return { keys, feel: move.kind === "static" ? 0 : move.kind === "handheld" ? amount : 0.24 };
}

export function cameraStart(l: SetLayout, selfie: boolean): SetLayout {
  if (selfie) {
    const move = { kind: "static", amount: 0 } as const;
    return { ...l, move, cameraPath: cameraPreset(l, move) };
  }
  if (!l.cameraPath) return l;
  return { ...l, ...cameraPose(l.cameraPath.keys[0]) };
}

export function rebaseCameraPath(l: SetLayout, previous: SetLayout, selfie: boolean): SetLayout {
  if (!previous.cameraPath) return l;
  const start = previous.cameraPath.keys[0];
  const keys = previous.cameraPath.keys.map((key) => ({
    ...key,
    camPos: map3(l.camPos, (n, i) => n + (key.camPos[i] - start.camPos[i])),
    lookAt: map3(l.lookAt, (n, i) => n + (key.lookAt[i] - start.lookAt[i])),
    lens: clamp(l.lens * key.lens / start.lens, 8, 400),
  }));
  return cameraStart({ ...l, cameraPath: { ...previous.cameraPath, keys } }, selfie);
}

export function alignCameraStart(layout: SetLayout, path: CameraPath, composition: CameraPose, selfie: boolean): SetLayout {
  return rebaseCameraPath({ ...layout, ...cameraPose(composition) }, { ...layout, cameraPath: path }, selfie);
}

export function scaleCameraPose<T extends CameraPose>(pose: T, scale: number): T {
  const lookAt = map3(pose.lookAt, (n, i) => i === 2 ? n * scale : n);
  const camPos = map3(lookAt, (n, i) => n + (pose.camPos[i] - pose.lookAt[i]) * scale);
  return { ...pose, camPos, lookAt };
}

function sampleRaw(path: CameraPath, t: number): CameraPose {
  const { keys } = path;
  const next = keys.findIndex((key) => key.time >= t);
  if (next <= 0) return keys[next < 0 ? keys.length - 1 : 0];
  const b = keys[next], a = keys[next - 1], p = keys[next - 2], q = keys[next + 1];
  const dt = b.time - a.time;
  const u = clamp((t - a.time) / dt), u2 = u * u, u3 = u2 * u;
  const h = (x: number, y: number, prev?: number, after?: number) => {
    const m0 = p && prev !== undefined ? (y - prev) * dt / (b.time - p.time) : 0;
    const m1 = q && after !== undefined ? (after - x) * dt / (q.time - a.time) : 0;
    const overshoot = !q && path.feel > 0 ? (3.20 + 0.45 * path.feel) * u3 * (1 - u) ** 2 : 0;
    return x + (y - x) * (3 * u2 - 2 * u3 + overshoot) + (u3 - 2 * u2 + u) * m0 + (u3 - u2) * m1;
  };
  return {
    camPos: map3(a.camPos, (n, i) => h(n, b.camPos[i], p?.camPos[i], q?.camPos[i])),
    lookAt: map3(a.lookAt, (n, i) => h(n, b.lookAt[i], p?.lookAt[i], q?.lookAt[i])),
    lens: clamp(h(a.lens, b.lens, p?.lens, q?.lens), 8, 400),
  };
}

export function sampleCamera(l: SetLayout, path: CameraPath, time: number, seconds: number, seed: string, selfie: boolean, shake = true): CameraPose & { roll: number } {
  const t = clamp(time);
  const pose = sampleRaw(path, t);
  const sec = t * seconds;
  const s = Array.from(seed).reduce((n, c) => Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
  const wave = (i: number, hz: number) => {
    const phase = (Math.imul(s, 109 + i * 38) >>> 0) / 2 ** 32 * TAU;
    return 0.20 * Math.sin(sec * 0.63 + phase) + 0.54 * Math.sin(sec * hz + phase + 0.4 * Math.sin(sec * 1.9 + phase)) + 0.26 * Math.sin(sec * hz * 2.17 + phase * 1.6);
  };
  const feel = shake ? path.feel * clamp(sec / 0.25) : 0;
  const camPos = map3(pose.camPos, (n, i) => n + feel * (i === 2 ? 0.055 : 0.032) * wave(i, 5.1 + i * 0.8));
  const lookAt = map3(pose.lookAt, (n, i) => n + feel * 0.022 * wave(i + 3, 4.3 + i * 0.5));
  const bounded = restrictSelfie({ camPos, lookAt, lens: pose.lens, roll: feel ? feel * 0.035 * wave(6, 4.8) : 0 }, l, selfie, t);
  return distance(bounded.camPos, bounded.lookAt) > 0.001 ? bounded : { ...bounded, lookAt: map3(bounded.camPos, (n, i) => n + (i === 1 ? 1 : 0)) };
}

export function cameraPathMotion(path: CameraPath): string[] {
  const directions = new Map<string, number>();
  const add = (direction: string, amount: number) => directions.set(direction, (directions.get(direction) ?? 0) + amount);
  for (let i = 1; i < path.keys.length; i++) {
    const a = path.keys[i - 1], b = path.keys[i];
    const ar = Math.hypot(a.camPos[0] - a.lookAt[0], a.camPos[1] - a.lookAt[1]);
    const br = Math.hypot(b.camPos[0] - a.lookAt[0], b.camPos[1] - a.lookAt[1]);
    const angle = (k: CameraKey) => Math.atan2(k.camPos[1] - a.lookAt[1], k.camPos[0] - a.lookAt[0]);
    const turn = Math.atan2(Math.sin(angle(b) - angle(a)), Math.cos(angle(b) - angle(a)));
    const perspectiveTurn = Math.atan2(b.lookAt[1] - b.camPos[1], b.lookAt[0] - b.camPos[0]) - Math.atan2(a.lookAt[1] - a.camPos[1], a.lookAt[0] - a.camPos[0]);
    const pan = Math.atan2(Math.sin(perspectiveTurn), Math.cos(perspectiveTurn));
    const aim = (k: CameraKey) => Math.atan2(k.lookAt[2] - k.camPos[2], Math.hypot(k.lookAt[0] - k.camPos[0], k.lookAt[1] - k.camPos[1]));
    const rise = b.camPos[2] - a.camPos[2], zoom = (b.lens - a.lens) / a.lens;
    if (Math.abs(br - ar) > 0.025) add(br < ar ? "push in" : "pull back", Math.abs(br - ar) / Math.max(0.5, ar));
    if (Math.abs(turn) > 0.02) add(turn < 0 ? "move left around the subject" : "move right around the subject", Math.abs(turn));
    else if (Math.abs(pan) > 0.02) add(pan > 0 ? "pan left" : "pan right", Math.abs(pan));
    if (Math.abs(rise) > 0.025) add(rise > 0 ? "rise" : "lower", Math.abs(rise));
    else if (Math.abs(aim(b) - aim(a)) > 0.02) add(aim(b) > aim(a) ? "tilt up" : "tilt down", Math.abs(aim(b) - aim(a)));
    if (Math.abs(zoom) > 0.015) add(zoom > 0 ? "zoom in" : "zoom out", Math.abs(zoom));
  }
  return [...directions].map(([direction, amount]) => `${direction} ${amount > 0.65 ? "substantially" : amount > 0.28 ? "moderately" : "slightly"}`);
}
