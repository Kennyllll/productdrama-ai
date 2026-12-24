export type MotionPose = { x: number; y: number; z: number; yaw: number };
export type MotionKey = MotionPose & { time: number };
export type MotionTrack = { target: string; keys: MotionKey[] };
export const MAX_MOTION_KEYS = 24;
const rest: MotionPose = { x: 0, y: 0, z: 0, yaw: 0 };

export function productProxySize(size: string | undefined, lengthCm?: number | null): [number, number, number] {
  const dimensions = size?.match(/(\d+(?:\.\d+)?)\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*(mm|cm|m|毫米|厘米|米)/i);
  if (dimensions) {
    const unit = dimensions[4].toLowerCase();
    const scale = /^(mm|毫米)$/.test(unit) ? 1000 : /^(cm|厘米)$/.test(unit) ? 100 : 1;
    const [length, width, height] = dimensions.slice(1, 4).map((v) => Number(v) / scale);
    if ([length, width, height].every((n) => n >= 0.01 && n <= 20)) return [length, height, width];
  }
  const length = lengthCm && lengthCm >= 1 && lengthCm <= 2000 ? lengthCm / 100 : 0.5;
  return [length, length, length];
}

export function cleanSceneMotion(value: unknown): MotionTrack[] | undefined {
  if (!Array.isArray(value) || value.length > 25) return undefined;
  const targets = new Set<string>();
  const tracks: MotionTrack[] = [];
  for (const item of value) {
    if (!item || typeof item.target !== "string" || !/^(product|figure:.{1,80})$/.test(item.target) ||
      targets.has(item.target) || !Array.isArray(item.keys) || !item.keys.length || item.keys.length > MAX_MOTION_KEYS) return undefined;
    targets.add(item.target);
    const keys: MotionKey[] = [];
    const times = new Set<number>();
    for (const key of item.keys) {
      if (!key) return undefined;
      const { time, x, y, z, yaw } = key as MotionKey;
      if (![time, x, y, z, yaw].every(Number.isFinite) || time < 0 || time > 1 || times.has(time) ||
        Math.abs(x) > 20 || Math.abs(y) > 20 || z < 0 || z > 3 || Math.abs(yaw) > 360) return undefined;
      times.add(time);
      keys.push({ time, x, y, z, yaw });
    }
    tracks.push({ target: item.target, keys: keys.sort((a, b) => a.time - b.time) });
  }
  return tracks;
}

export function sampleMotion(keys: readonly MotionKey[] | undefined, time: number): MotionPose {
  if (!keys?.length) return rest;
  const i = keys.findIndex((k) => k.time >= time);
  if (i === 0) return keys[0];
  if (i < 0) return keys[keys.length - 1];
  const a = keys[i - 1], b = keys[i];
  const t = (time - a.time) / (b.time - a.time);
  const mix = (f: keyof MotionPose) => a[f] + (b[f] - a[f]) * t;
  return { x: mix("x"), y: mix("y"), z: mix("z"), yaw: mix("yaw") };
}
