import { figureDims, figuresOf, presetPose, rideOf, type FigureSpec, type ProductRig } from "@/lib/figures";
import type { SetLayout } from "@/lib/production-repo";
import { sampleMotion } from "@/lib/scene-motion";
import { gripCount, gripHandlebar, PUSH_RE, relSpot, touchSeat, touchesSeat, wantsGrip, wantsSeat, type StagePose } from "@/lib/stage-rules";

export const noviceStagePose = (l: SetLayout): StagePose => ({
  ...l, figures: figuresOf(l), bikeYaw: l.bikeYaw ?? 0, bikeLift: l.bikeLift ?? 0,
  bikePitch: l.bikePitch ?? 0, bikeRoll: l.bikeRoll ?? 0, bikeGround: l.bikeGround ?? 0,
});

export const noviceWantsGrip = (f: FigureSpec) => !f.onProduct && !wantsSeat(f) && (wantsGrip(f) || f.pose === "hold" || PUSH_RE.test(f.action ?? "") || /把(?:平衡车|自行车|三轮车|车)递给/.test(f.action ?? ""));

export function noviceMissingContact(layout: SetLayout, rig: ProductRig) {
  const d = noviceStagePose(layout);
  return Boolean(d.bike && d.figures.some((f) => noviceWantsGrip(f)
    ? gripCount(f, d, rig) !== 2 : !f.onProduct && wantsSeat(f) && !touchesSeat(f, d, rig)));
}

export const noviceHandAdjusted = (layout?: SetLayout | null) => /^手动调整/.test(layout?.source ?? "");

export const clearOfPeople = (f: FigureSpec, others: FigureSpec[]) => others.every((other) =>
  f.id === other.id || Math.hypot(f.dx - other.dx, f.dy - other.dy) >= 0.38);

export function clearOfBikeBody(f: FigureSpec, d: StagePose, rig: ProductRig, [length, height, width]: readonly [number, number, number]) {
  if (!d.bike || f.onProduct) return true;
  const p = { ...presetPose(f.kind, f.pose === "ride" ? "stand" : f.pose, rideOf(rig), f.h), ...f.custom };
  const h = figureDims(f.kind, f.h).H;
  const a = Math.PI - f.yaw * Math.PI / 180, b = d.bikeYaw * Math.PI / 180;
  const roll = d.bikeRoll * Math.PI / 180, pitch = d.bikePitch * Math.PI / 180;
  const volumes = [
    [-length / 2, length / 2, 0, height * .32, width * .10],
    [-length * .27, Math.max(length * .26, rig.gripFwd), height * .25, Math.min(height, rig.gripY * .94), width * .25],
    [rig.gripFwd - .07 * length, rig.gripFwd + .07 * length, rig.gripY - .04, rig.gripY + .035, width / 2],
  ];
  const clear = (x: number, y: number, z: number, radius: number) => {
    const dx = f.dx + x * Math.cos(a) + z * Math.sin(a);
    const dy = f.dy + x * Math.sin(a) - z * Math.cos(a);
    const worldAlong = -dx * Math.sin(b) + dy * Math.cos(b);
    const worldSide = dx * Math.cos(b) + dy * Math.sin(b);
    const worldUp = y + (f.lift ?? 0) - d.bikeLift;
    const across = worldSide * Math.cos(roll) + worldUp * Math.sin(roll);
    const rolledUp = worldUp * Math.cos(roll) - worldSide * Math.sin(roll);
    const along = worldAlong * Math.cos(pitch) + rolledUp * Math.sin(pitch);
    const up = rolledUp * Math.cos(pitch) - worldAlong * Math.sin(pitch);
    return volumes.every(([front, back, bottom, top, halfWidth]) => Math.hypot(
      Math.max(front - along, along - back, 0), Math.max(bottom - up, up - top, 0), Math.max(Math.abs(across) - halfWidth, 0)) >= radius);
  };
  return clear(...p.hip, 0.09 * h) &&
    clear(p.hip[0], p.hip[1] + 0.2 * h * Math.cos(p.lean), p.hip[2] + 0.2 * h * Math.sin(p.lean), 0.09 * h) &&
    clear(p.footL[0], p.footL[1], p.footL[2] + 0.045 * h, 0.065 * h) &&
    clear(p.footR[0], p.footR[1], p.footR[2] + 0.045 * h, 0.065 * h);
}

export function repairNoviceGrip<T extends SetLayout>(l: T, rig: ProductRig, dims: readonly [number, number, number]): T {
  if (!l.bike) return l;
  const d = noviceStagePose(l);
  const figures = d.figures.filter((f) => f.onProduct);
  const cam: [number, number] = [l.camPos[0], l.camPos[1]];
  const clear = (f: FigureSpec) => clearOfBikeBody(f, d, rig, dims) && clearOfPeople(f, figures);
  for (const f of d.figures.filter((f) => !f.onProduct && (noviceWantsGrip(f) || wantsSeat(f)))) {
    if (wantsSeat(f)) figures.push(touchesSeat(f, d, rig) && clear(f) ? f : touchSeat(d, f, rig, cam, clear));
    else figures.push(gripCount(f, d, rig) === 2 && clear(f) ? f : gripHandlebar(d, f, rig, true, cam, clear));
  }
  for (const f of d.figures.filter((f) => !figures.some((person) => person.id === f.id))) {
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
        wantsSeat(original) && touchesSeat(original, start, rig) && !touchesSeat(f, d, rig)) lostGrip.add(f.id);
    }
  }
  return { overlap, lostGrip };
}
