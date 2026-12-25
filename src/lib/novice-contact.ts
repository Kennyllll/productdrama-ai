import { figureDims, figuresOf, presetPose, rideOf, type FigureSpec, type ProductRig } from "@/lib/figures";
import type { SetLayout } from "@/lib/production-repo";
import { sampleMotion } from "@/lib/scene-motion";
import { gripCount, PUSH_RE, relSpot, touchSeat, touchesSeat, wantsGrip, wantsSeat, type StagePose } from "@/lib/stage-rules";
import { holdHasContact, holdPosture, naturalHold, placeNaturalHold, requestedHold } from "@/lib/novice-holds";

export const noviceStagePose = (l: SetLayout): StagePose => ({
  ...l, figures: figuresOf(l), bikeYaw: l.bikeYaw ?? 0, bikeLift: l.bikeLift ?? 0,
  bikePitch: l.bikePitch ?? 0, bikeRoll: l.bikeRoll ?? 0, bikeGround: l.bikeGround ?? 0,
});

export const noviceWantsGrip = (f: FigureSpec) => !f.onProduct && (Boolean(f.bikeHold || requestedHold(f.action ?? "")) ||
  !wantsSeat(f) && (wantsGrip(f) || f.pose === "hold" || PUSH_RE.test(f.action ?? "") || /把(?:平衡车|自行车|三轮车|车)递给/.test(f.action ?? "")));

export function noviceMissingContact(layout: SetLayout, rig: ProductRig) {
  const d = noviceStagePose(layout);
  return Boolean(d.bike && d.figures.some((f) => noviceWantsGrip(f)
    ? !holdHasContact(f, d, rig) : !f.onProduct && wantsSeat(f) && !touchesSeat(f, d, rig)));
}

export const noviceNeedsNaturalHold = (layout: SetLayout, rig: ProductRig) =>
  Boolean(layout.bike && figuresOf(layout).some((f) => noviceWantsGrip(f) && (!f.bikeHold || !naturalHold(holdPosture(f, rig)))));

export const noviceHandAdjusted = (layout?: SetLayout | null) => /^手动调整/.test(layout?.source ?? "");

export const clearOfPeople = (f: FigureSpec, others: FigureSpec[]) => others.every((other) =>
  f.id === other.id || Math.hypot(f.dx - other.dx, f.dy - other.dy) >= 0.38);

export function bikeBodyHits(f: FigureSpec, d: StagePose, rig: ProductRig, [length, height, width]: readonly [number, number, number], legacy = false) {
  if (!d.bike || f.onProduct) return [];
  const p = { ...presetPose(f.kind, f.pose === "ride" ? "stand" : f.pose, rideOf(rig), f.h), ...f.custom };
  const h = figureDims(f.kind, f.h).H;
  const a = Math.PI - f.yaw * Math.PI / 180, b = d.bikeYaw * Math.PI / 180;
  const roll = d.bikeRoll * Math.PI / 180, pitch = d.bikePitch * Math.PI / 180;
  const box = ([lo, hi, bottom, top, half]: number[], [along, up, side]: number[]) => Math.hypot(
    Math.max(lo - along, along - hi, 0), Math.max(bottom - up, up - top, 0), Math.max(Math.abs(side) - half, 0));
  const wheelR = Math.min(length * .15, height * .23);
  const axle = length / 2 - wheelR;
  const tube = (a: [number, number], b: [number, number], [x, y, z]: number[]) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t, z) - width * .062;
  };
  const check = (joint: string, x: number, y: number, z: number, radius: number) => {
    const dx = f.dx + x * Math.cos(a) + z * Math.sin(a);
    const dy = f.dy + x * Math.sin(a) - z * Math.cos(a);
    const worldAlong = -dx * Math.sin(b) + dy * Math.cos(b);
    const worldSide = dx * Math.cos(b) + dy * Math.sin(b);
    const worldUp = y + (f.lift ?? 0) - d.bikeLift;
    const across = worldSide * Math.cos(roll) + worldUp * Math.sin(roll);
    const rolledUp = worldUp * Math.cos(roll) - worldSide * Math.sin(roll);
    const along = worldAlong * Math.cos(pitch) + rolledUp * Math.sin(pitch);
    const up = rolledUp * Math.cos(pitch) - worldAlong * Math.sin(pitch);
    const point = [along, up, across];
    const parts: [string, number][] = legacy ? [
      ["wheel span", box([-length / 2, length / 2, 0, height * .32, width * .10], point)],
      ["frame span", box([-length * .27, Math.max(length * .26, rig.gripFwd), height * .25, Math.min(height, rig.gripY * .65), width * .18], point)],
      ["seat", box([-rig.seatBack - length * .10, -rig.seatBack + length * .08, rig.seatY - .07, rig.seatY, width * .23], point)],
      ["steering column box", box([rig.gripFwd - length * .08, rig.gripFwd + length * .08, height * .25, rig.gripY, width * .17], point)],
      ["handlebar", box([rig.gripFwd - .07 * length, rig.gripFwd + .07 * length, rig.gripY - .04, rig.gripY + .035, width / 2], point)],
    ] : [
      ...[-axle, axle].map((center): [string, number] => [center > 0 ? "front wheel" : "rear wheel",
        Math.hypot(Math.max(0, Math.hypot(along - center, up - wheelR) - wheelR), Math.max(0, Math.abs(across) - width * .074))]),
      ["main frame tube", tube([-axle, wheelR], [length * .17, height * .61], point)],
      ["saddle tube", tube([-rig.seatBack, rig.seatY], [-rig.seatBack - length * .06, height * .32], point)],
      ["fork and steering tube", tube([axle, wheelR], [rig.gripFwd, rig.gripY], point)],
      ["seat", box([-rig.seatBack - length * .088, -rig.seatBack + length * .088, rig.seatY - height * .067, rig.seatY, width * .148], point)],
      ["handlebar", box([rig.gripFwd - width * .056, rig.gripFwd + width * .056, rig.gripY - width * .056, rig.gripY + width * .056, width / 2], point)],
    ];
    return parts.filter(([, distance]) => distance < radius).map(([part, distance]) => ({ joint, part, point, radius, distance }));
  };
  return [
    ...check("hips", ...p.hip, 0.09 * h),
    ...check("torso", p.hip[0], p.hip[1] + 0.2 * h * Math.cos(p.lean), p.hip[2] + 0.2 * h * Math.sin(p.lean), 0.09 * h),
    ...check("left foot", p.footL[0], p.footL[1], p.footL[2] + 0.045 * h, 0.065 * h),
    ...check("right foot", p.footR[0], p.footR[1], p.footR[2] + 0.045 * h, 0.065 * h),
  ];
}

export const clearOfBikeBody = (f: FigureSpec, d: StagePose, rig: ProductRig, dims: readonly [number, number, number]) =>
  bikeBodyHits(f, d, rig, dims).length === 0;

export function repairNoviceGrip<T extends SetLayout>(l: T, rig: ProductRig, dims: readonly [number, number, number]): T {
  if (!l.bike) return l;
  const d = noviceStagePose(l);
  const figures = d.figures.filter((f) => f.onProduct);
  const stoodBack: FigureSpec[] = [];
  const cam: [number, number] = [l.camPos[0], l.camPos[1]];
  const clear = (f: FigureSpec) => clearOfBikeBody(f, d, rig, dims) && clearOfPeople(f, figures);
  for (const f of d.figures.filter((f) => !f.onProduct && (noviceWantsGrip(f) || wantsSeat(f)))) {
    if (noviceWantsGrip(f)) {
      const hold = f.bikeHold && holdHasContact(f, d, rig) && naturalHold(holdPosture(f, rig)) && clear(f)
        ? f : placeNaturalHold(d, f, rig, dims, clear);
      if (hold) figures.push(hold);
      else stoodBack.push({ ...f, pose: "stand", custom: undefined, bikeHold: undefined });
    } else {
      figures.push(touchesSeat(f, d, rig) && clear(f) ? f : touchSeat(d, f, rig, cam, clear));
    }
  }
  for (const figure of d.figures.filter((f) => !figures.some((person) => person.id === f.id))) {
    const f = stoodBack.find((person) => person.id === figure.id) ?? figure;
    const choices = [f, ...[0.55, 0.7, 0.9, 1.1].flatMap((distance) =>
      [90, -90, 135, -135, 180, 45, -45, 0].map((angle) => ({ ...f, ...relSpot(d.bikeYaw, angle, distance) })))];
    figures.push(choices.find(clear) ?? f);
  }
  const sorted = d.figures.map((f) => figures.find((v) => v.id === f.id) ?? f);
  return sorted.some((f, i) => f !== d.figures[i]) ? { ...l, figures: sorted } : l;
}

export function noviceMotionPose(l: SetLayout, rig: ProductRig, time: number): StagePose {
  const d = noviceStagePose(l);
  const motion = (target: string) => sampleMotion(l.sceneMotion?.find((track) => track.target === target)?.keys, time);
  const m = motion("product");
  const yaw = m.yaw * Math.PI / 180;
  return { ...d, bike: d.bike && [d.bike[0] + m.x, d.bike[1] + m.y], bikeLift: d.bikeLift + m.z, bikeYaw: d.bikeYaw + m.yaw,
    figures: d.figures.map((f) => {
      if (f.onProduct) return f;
      const own = `figure:${f.id}`;
      if ((gripCount(f, d, rig) || touchesSeat(f, d, rig)) && !l.sceneMotion?.some((track) => track.target === own)) {
        return { ...f, dx: f.dx * Math.cos(yaw) - f.dy * Math.sin(yaw), dy: f.dx * Math.sin(yaw) + f.dy * Math.cos(yaw),
          lift: (f.lift ?? 0) + m.z, yaw: f.yaw - m.yaw };
      }
      const n = motion(own);
      return { ...f, dx: f.dx + n.x - m.x, dy: f.dy + n.y - m.y, lift: (f.lift ?? 0) + n.z, yaw: f.yaw + n.yaw };
    }) };
}

export function noviceMotionIssues(l: SetLayout, rig: ProductRig, dims: readonly [number, number, number]) {
  const overlap = new Set<string>(), lostGrip = new Set<string>();
  const start = noviceStagePose(l);
  const times = new Set([0, 0.25, 0.5, 0.75, 1]);
  for (const track of l.sceneMotion ?? []) for (const key of track.keys) times.add(key.time);
  for (const time of times) {
    const d = noviceMotionPose(l, rig, time);
    for (const f of d.figures) {
      if (!clearOfBikeBody(f, d, rig, dims) || !clearOfPeople(f, d.figures)) overlap.add(f.id);
      const original = start.figures.find((v) => v.id === f.id)!;
      if (gripCount(f, d, rig) < gripCount(original, start, rig) ||
        (original.bikeHold === "grip-seat" || wantsSeat(original)) && touchesSeat(original, start, rig) && !touchesSeat(f, d, rig)) lostGrip.add(f.id);
    }
  }
  return { overlap, lostGrip };
}
