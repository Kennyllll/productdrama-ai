import type { SetLayout } from "@/lib/production-repo";
import { cameraPreset, rebaseCameraPath, sampleCamera } from "@/lib/camera-path";
import { productProxySize, type MotionKey } from "@/lib/scene-motion";
import { fitPeople, lowerProductFrame, MAX_GROUND_PCT, productGroundPct, productPresentation } from "@/lib/shorts-set";
import { project } from "@/lib/brain-camera";
import { figureDims, figuresOf, presetPose, type P3 } from "@/lib/figures";
import { itemAt, productPoint, wallBetween } from "@/lib/stage-rules";
import type { SceneItem } from "@/lib/shorts-scenes";

export function noviceProductDimensions(size: string | undefined, model?: { lengthCm: number | null; cad?: { ok: boolean; widthCm: number | null; heightCm: number | null } | null } | null, gripY?: number) {
  if (!model) {
    const [length, height, width] = productProxySize(size);
    return { length, height, width };
  }
  const length = (model.lengthCm || 80) / 100;
  const cad = model.cad?.ok ? model.cad : undefined;
  return { length, height: cad?.heightCm ? cad.heightCm / 100 : gripY ?? 0.6, width: cad?.widthCm ? cad.widthCm / 100 : length * 0.45 };
}

export function restNoviceBalanceBike(layout: SetLayout, width: number): SetLayout {
  if (!layout.bike || layout.figure || layout.figures?.length) return layout;
  const roll = 85;
  const ground = width / 2 * Math.sin(roll * Math.PI / 180);
  return { ...layout, bikeLift: ground, bikeGround: ground, bikeRoll: roll };
}

export function frameNoviceLayout(layout: SetLayout, length: number, height: number, width: number, selfie = false): SetLayout {
  if (!layout.bike || selfie) return layout;
  const [x, y] = layout.bike;
  const fitted = lowerProductFrame(layout, length, height, width);
  const fit = productPresentation(fitted, length, height, width);
  if (fit.safe && fit.large || layout.figure || layout.figures?.length) return fitted === layout ? layout : rebaseCameraPath(fitted, layout, false);
  const scale = Math.max(length, height, width);
  const z = layout.bikeLift ?? layout.bikeGround ?? 0;
  const heading = Math.atan2(layout.camPos[1] - y, layout.camPos[0] - x);
  const scaled = lowerProductFrame({
    ...layout,
    camPos: [x + 2 * scale * Math.cos(heading), y + 2 * scale * Math.sin(heading), z + height / 2 + 0.35 * scale],
    lookAt: [x, y, z + height / 2],
  }, length, height, width);
  return rebaseCameraPath(scaled, layout, false);
}

export function autoFrameNovice(layout: SetLayout, length: number, height: number, width: number, items: SceneItem[] = [], keepGround = true, distance?: number, elevation?: number): SetLayout {
  const [x, y] = layout.bike ?? [0, 0];
  const people = figuresOf(layout).flatMap((f): P3[] => {
    const h = f.h ?? (f.kind === "adult" ? 1.75 : 0.95);
    const half = h * 0.14;
    const riding = f.onProduct && !!layout.bike;
    const px = x + (riding ? 0 : f.dx), py = y + (riding ? 0 : f.dy);
    const foot = riding ? (layout.bikeLift ?? 0) : (f.lift ?? 0);
    const d = figureDims(f.kind, f.h);
    const pose = { ...presetPose(f.kind, f.pose, undefined, f.h), ...f.custom };
    const head = riding ? Math.max(height, foot + h * 0.9) : foot + pose.hip[1] + (d.torso + d.neck + d.headR) * Math.cos(pose.lean) + d.headR;
    return [-half, half].flatMap((dx) => [-half, half].flatMap((dy): P3[] =>
      [[px + dx, py + dy, foot], [px + dx, py + dy, head]]));
  });
  if (!layout.bike && !people.length) return layout;
  const [cx, cz, ny] = productPoint({ ...layout, bikeLift: layout.bikeLift ?? layout.bikeGround }, [0, height / 2, 0]);
  const subjects: P3[] = layout.bike ? [...people, [cx, -ny, cz]] : people;
  const range = ([0, 1, 2] as const).map((axis) => [Math.min(...subjects.map((pt) => pt[axis])), Math.max(...subjects.map((pt) => pt[axis]))]);
  const aim = range.map(([lo, hi]) => (lo + hi) / 2) as P3;
  const dx = layout.camPos[0] - aim[0], dy = layout.camPos[1] - aim[1];
  const heading = dx || dy ? Math.atan2(dy, dx) : -Math.PI / 2;
  const scale = Math.max(layout.bike ? Math.max(length, width, height) : 0, ...range.map(([lo, hi]) => hi - lo)) * layout.lens / 28;
  const poses = [aim[2], aim[2] - scale * 0.12, aim[2] - scale * 0.25, aim[2] - scale * 0.4, aim[2] - scale * 0.6];
  let best: { layout: SetLayout; score: number } | undefined;
  let centered: { layout: SetLayout; score: number } | undefined;
  const consider = (candidate: SetLayout) => {
    const at: [number, number] = [candidate.camPos[0], candidate.camPos[1]];
    if (items.length && (wallBetween(at, candidate.camPos[2], items) || itemAt(at, candidate.camPos[2], items))) return;
    const pts = people.map((p) => project(candidate, p));
    if (pts.some((p) => !p || p.some((v) => Math.abs(v) > 0.92))) return;
    if (candidate.bike) {
      const fit = productPresentation(candidate, length, height, width);
      if (!fit.safe || !fit.large) return;
    }
    const dist = Math.hypot(candidate.camPos[0] - aim[0], candidate.camPos[1] - aim[1]);
    const score = (distance === undefined ? dist : Math.abs(dist - distance * scale)) + Math.abs(candidate.lookAt[2] - aim[2]);
    if (!centered || score < centered.score) centered = { layout: candidate, score };
    if (candidate.bike && keepGround && (productGroundPct(candidate, length) ?? Infinity) > MAX_GROUND_PCT) return;
    if (!best || score < best.score) best = { layout: candidate, score };
  };
  for (const angle of [0, 25, -25, 55, -55]) {
    const a = heading + angle * Math.PI / 180;
    const distances = [1.05, 1.25, 1.5, 1.75, 2, 2.35, 2.7, 3.1, 3.6];
    for (const k of distance === undefined ? distances : [distance, ...distances]) {
      const d = scale * k;
      for (const z of keepGround ? poses : [aim[2]]) {
        consider({ ...layout, lookAt: [aim[0], aim[1], z],
          camPos: [aim[0] + d * Math.cos(a), aim[1] + d * Math.sin(a), elevation ?? Math.max(0.25, aim[2] + Math.min(0.45, d * 0.23))] });
      }
    }
    if (best) break;
  }
  if (best) return rebaseCameraPath(best.layout, layout, false);
  const fallback = people.length && layout.bike ? fitPeople({ ...layout, figures: figuresOf(layout) }, length, items) : layout;
  const fitted = frameNoviceLayout(fallback, length, height, width);
  if (centered) {
    const fit = productPresentation(fitted, length, height, width);
    if (!fit.safe || !fit.large || (productGroundPct(fitted, length) ?? Infinity) > MAX_GROUND_PCT) {
      return rebaseCameraPath(centered.layout, layout, false);
    }
  }
  return rebaseCameraPath(fitted, layout, false);
}

export const NOVICE_ACTIONS = {
  still: { label: "保持原位", description: "从头到尾不换位置、不转向" },
  slide: { label: "横向移动", description: "沿场地横向移动 15 厘米，不改变朝向" },
  turn: { label: "原地转向", description: "原地转约 15°，不换位置" },
} as const;
type NoviceAction = keyof typeof NOVICE_ACTIONS;

export const NOVICE_MOVE_DESCRIPTIONS = {
  static: "相机从头到尾不动",
  handheld: "相机在原位轻微晃动，不主动靠近或远离",
  push: "相机向前靠近，最多缩短约三成距离",
  pull: "相机向后拉远，最多增加约一半距离",
  orbitL: "相机朝左绕拍，最多转约 35°",
  orbitR: "相机朝右绕拍，最多转约 35°",
  rise: "相机垂直升高，最多约 75 厘米",
  lower: "相机垂直降低，最多约 75 厘米",
} satisfies Record<NonNullable<SetLayout["move"]>["kind"], string>;

export function noviceActionKeys(action: NoviceAction): MotionKey[] {
  const start = { time: 0, x: 0, y: 0, z: 0, yaw: 0 };
  return action === "still" ? [] : [start, { ...start, time: 1, x: action === "slide" ? 0.15 : 0, yaw: action === "turn" ? 15 : 0 }];
}

export function noviceActionOf(keys: MotionKey[]): NoviceAction | "custom" {
  if (!keys.length) return "still";
  return (["slide", "turn"] as const).find((action) => {
    const preset = noviceActionKeys(action);
    return keys.length === preset.length && keys.every((key, i) =>
      (Object.keys(key) as (keyof MotionKey)[]).every((field) => Math.abs(key[field] - preset[i][field]) < 0.0001));
  }) ?? "custom";
}

export function noviceCameraPreset(layout: SetLayout, move: NonNullable<SetLayout["move"]>, length: number, height: number, width: number) {
  const safe = (path: ReturnType<typeof cameraPreset>) =>
    Array.from({ length: 17 }, (_, i) => sampleCamera(layout, path, i / 16, 4, "", false, false)).every((pose) => {
      const fit = productPresentation({ ...layout, ...pose }, length, height, width);
      return fit.safe && fit.large;
    });
  for (const scale of [1, 0.75, 0.5, 0.25, 0.125, 0.0625]) {
    const path = cameraPreset(layout, { ...move, amount: move.amount * scale });
    if (safe(path)) return path;
  }
  if (move.kind === "push" || move.kind === "pull") {
    const depth = (pose: Pick<SetLayout, "camPos" | "lookAt">) => Math.hypot(...pose.camPos.map((x, i) => x - pose.lookAt[i]));
    const start = depth(layout);
    for (const scale of [1, 0.5, 0.25, 0.125]) {
      const path = cameraPreset(layout, { ...move, amount: move.amount * scale });
      const adjusted = { ...path, keys: path.keys.map((key) => ({ ...key, lens: Math.max(8, Math.min(400, key.lens * depth(key) / Math.max(0.01, start))) })) };
      if (safe(adjusted)) return adjusted;
    }
  }
  const stationary = cameraPreset(layout, { kind: "static", amount: 0 });
  if (safe(stationary)) return stationary;
  return cameraPreset(layout, move);
}
