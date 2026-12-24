import type { SetLayout } from "@/lib/production-repo";
import { cameraPose, rebaseCameraPath } from "@/lib/camera-path";
import { figuresOf } from "@/lib/figures";

export type HandleObject = "product" | "camera" | `figure:${string}`;
export type SceneHandle = "move" | "turn" | "height" | "distance" | "zoom" | "aim";
export type HandleDelta = { x: number; y: number; across: number; up: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (n: number) => Math.round(n * 1000) / 1000;
const angle = (n: number) => ((n % 360) + 540) % 360 - 180;

export function dragSceneObject(l: SetLayout, object: HandleObject, handle: SceneHandle, d: HandleDelta): SetLayout {
  if (!d.x && !d.y && !d.across && !d.up) return l;
  if (object === "camera") {
    const { camPos: c, lookAt: a, lens } = l;
    const pose = cameraPose(l);
    const x = a[0] - c[0], y = a[1] - c[1];
    const radius = Math.hypot(x, y);
    const heading = radius > 0.001 ? Math.atan2(y, x) : 0;
    if (handle === "move") {
      pose.camPos = [round(c[0] + d.x), round(c[1] + d.y), c[2]];
      pose.lookAt = [round(a[0] + d.x), round(a[1] + d.y), a[2]];
    } else if (handle === "turn") {
      const turn = heading - d.across * 2.4;
      pose.lookAt = [c[0] + Math.max(radius, 0.25) * Math.cos(turn), c[1] + Math.max(radius, 0.25) * Math.sin(turn), a[2]];
    } else if (handle === "height") {
      pose.camPos = [c[0], c[1], round(clamp(c[2] + d.up, 0.05, 6))];
    } else if (handle === "distance") {
      const dist = clamp(radius - d.across, 0.25, 60);
      pose.camPos = [round(a[0] - dist * Math.cos(heading)), round(a[1] - dist * Math.sin(heading)), c[2]];
    } else if (handle === "zoom") {
      pose.lens = round(clamp(lens * Math.exp(d.across * 0.9), 8, 400));
    } else {
      pose.lookAt = [round(a[0] + d.across * Math.sin(heading)), round(a[1] - d.across * Math.cos(heading)), round(a[2] + d.up)];
    }
    return rebaseCameraPath({ ...l, ...pose }, l, false);
  }
  if (handle !== "move" && handle !== "turn" && handle !== "height") return l;
  if (object === "product") {
    if (!l.bike) return l;
    if (handle === "turn") return { ...l, bikeYaw: round(angle((l.bikeYaw ?? 0) + d.across * 135)) };
    if (handle === "height") return { ...l, bikeLift: round(clamp((l.bikeLift ?? l.bikeGround ?? 0) + d.up, l.bikeGround ?? 0, 3)) };
    return { ...l, bike: [round(l.bike[0] + d.x), round(l.bike[1] + d.y)],
      figures: figuresOf(l).map((f) => f.onProduct ? f : { ...f, dx: round(f.dx - d.x), dy: round(f.dy - d.y) }) };
  }
  const id = object.slice("figure:".length);
  return { ...l, figures: figuresOf(l).map((f) => {
    if (f.id !== id) return f;
    const base = f.onProduct && l.bike ? { ...f, onProduct: false, dx: 0, dy: 0, yaw: -(l.bikeYaw ?? 0), pose: "stand" as const, custom: undefined } : f;
    if (handle === "turn") return { ...base, yaw: round(angle(base.yaw + d.across * 135)) };
    if (handle === "height") return { ...base, lift: round(clamp((base.lift ?? 0) + d.up, 0, 3)) };
    return { ...base, dx: round(clamp(base.dx + d.x, -50, 50)), dy: round(clamp(base.dy + d.y, -50, 50)) };
  }) };
}
