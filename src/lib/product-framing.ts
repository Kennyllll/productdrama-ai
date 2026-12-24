import { Matrix4, Vector3 } from "three";
import type { CameraPose } from "./camera-path";

export type FrameBox = { left: number; top: number; right: number; bottom: number };
type V3 = CameraPose["camPos"];
export const toThree = ([x, y, z]: V3) => new Vector3(x, z, -y);
const fromThree = ({ x, y, z }: Vector3): V3 => [x, -z, y];
export const verticalFov = (lens: number, aspect: number) => 2 * Math.atan(18 / (lens * aspect)) * 180 / Math.PI;
const up = new Vector3(0, 1, 0);
const edges = (b: FrameBox) => [b.left, b.top, b.right, b.bottom];
export const framingError = (a: FrameBox, b: FrameBox) => Math.max(...edges(a).map((n, i) => Math.abs(n - edges(b)[i])));

export function projectProduct(points: readonly Vector3[], pose: CameraPose, aspect: number): FrameBox | null {
  const eye = toThree(pose.camPos);
  const e = new Matrix4().lookAt(eye, toThree(pose.lookAt), up).elements;
  const h = pose.lens / 36;
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const point of points) {
    const x = point.x - eye.x, y = point.y - eye.y, z = point.z - eye.z;
    const depth = -(x * e[8] + y * e[9] + z * e[10]);
    if (depth <= 0.03) return null;
    const u = 0.5 + h * (x * e[0] + y * e[1] + z * e[2]) / depth;
    const v = 0.5 - h * aspect * (x * e[4] + y * e[5] + z * e[6]) / depth;
    left = Math.min(left, u); right = Math.max(right, u);
    top = Math.min(top, v); bottom = Math.max(bottom, v);
  }
  return points.length ? { left, right, top, bottom } : null;
}

function linearSolve(a: number[][], b: number[]) {
  for (let i = 0; i < b.length; i++) {
    for (let j = i + 1; j < b.length; j++) {
      const ratio = a[j][i] / a[i][i];
      for (let k = i; k < b.length; k++) a[j][k] -= ratio * a[i][k];
      b[j] -= ratio * b[i];
    }
  }
  for (let i = b.length - 1; i >= 0; i--) {
    for (let j = i + 1; j < b.length; j++) b[i] -= a[i][j] * b[j];
    b[i] /= a[i][i];
  }
  return b;
}

export function fitProductFraming(points: readonly Vector3[], seed: CameraPose, aspect: number, target: FrameBox): CameraPose | null {
  if (!points.length || !edges(target).every((n) => Number.isFinite(n) && n >= 0 && n <= 1) ||
    target.right - target.left < 0.01 || target.bottom - target.top < 0.01 || !(aspect > 0)) return null;
  const min = points[0].clone(), max = points[0].clone();
  for (const p of points) { min.min(p); max.max(p); }
  const center = min.clone().lerp(max, 0.5);
  const radius = Math.max(0.05, min.distanceTo(max) / 2);
  const direction = toThree(seed.camPos).sub(center);
  if (direction.lengthSq() < 1e-8) direction.set(0, 0, 1);
  const distance = Math.max(radius + 0.06, direction.length());
  direction.normalize();
  const right = new Vector3().crossVectors(up, direction);
  if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
  right.normalize();
  const vertical = new Vector3().crossVectors(direction, right);
  const poseAt = ([d, x, y, u, v, zoom]: number[]): CameraPose => ({
    camPos: fromThree(center.clone().addScaledVector(direction, distance * Math.exp(d)).addScaledVector(right, x * radius).addScaledVector(vertical, y * radius)),
    lookAt: fromThree(center.clone().addScaledVector(right, u * radius).addScaledVector(vertical, v * radius)),
    lens: Math.max(8, Math.min(400, seed.lens * Math.exp(zoom))),
  });
  const desired = edges(target);
  const residual = (p: number[]) => {
    const box = projectProduct(points, poseAt(p), aspect);
    return box ? edges(box).map((n, i) => n - desired[i]) : null;
  };
  const merit = (r: number[]) => r.reduce((sum, n) => sum + n * n, 0);
  let p = [0, 0, 0, 0, 0, 0];
  let r = residual(p);
  let damping = 0.0001;
  for (let count = 0; r && count < 65 && Math.max(...r.map(Math.abs)) > 0.002; count++) {
    const J = p.map((_, i) => {
      const trial = [...p];
      trial[i] += 0.0001;
      return residual(trial)?.map((n, j) => (n - r![j]) / 0.0001) ?? [0, 0, 0, 0];
    });
    const dot = (a: number[], b: number[]) => a.reduce((sum, n, i) => sum + n * b[i], 0);
    const step = linearSolve(J.map((a, i) => J.map((b, j) => dot(a, b) + (i === j ? damping * (i === 5 ? 4 : 1) : 0))), J.map((a) => -dot(a, r!)));
    const trial = p.map((n, i) => n + Math.max(-0.6, Math.min(0.6, step[i])));
    const next = residual(trial);
    if (next && merit(next) < merit(r)) {
      p = trial;
      r = next;
      damping = Math.max(0.000001, damping / 2);
    } else if ((damping *= 5) > 10) break;
  }
  return r ? poseAt(p) : null;
}
