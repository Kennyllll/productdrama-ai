import { project } from "@/lib/brain-camera";
import { cameraPreset, sampleCamera } from "@/lib/camera-path";
import { figuresOf, type P3 } from "@/lib/figures";
import type { SetLayout } from "@/lib/production-repo";
import { sampleMotion } from "@/lib/scene-motion";
import { productPoint } from "@/lib/stage-rules";

type Box = [number, number, number, number];
type Subject = "product" | "people";
export type StageSample = { t: number; product?: Box; people?: Box };
const subjects = { product: "产品", people: "人物" } as const;
const center = (b: Box): [number, number] => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const extent = (b: Box) => b[3] - b[1];

function bounds(layout: SetLayout, points: P3[]): Box | undefined {
  if (!points.length) return;
  const projected = points.map((point) => project(layout, point));
  if (projected.some((point) => !point)) return;
  const xs = projected.map((point) => (1 + point![0]) / 2);
  const ys = projected.map((point) => (1 - point![1]) / 2);
  const box: Box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  return box.every((x) => x >= 0 && x <= 1) && extent(box) >= 0.1 ? box : undefined;
}

export function stageSamples(layout: SetLayout, dims: { length: number; height: number; width: number }, times: number[], seconds: number, product: boolean): StageSample[] {
  return times.map((t) => {
    const time = Math.max(0, Math.min(1, t / Math.max(seconds, 1)));
    const motion = (id: string) => sampleMotion(layout.sceneMotion?.find((track) => track.target === id)?.keys, time);
    const m = motion("product");
    const base = layout.bike ?? [0, 0];
    const pose: SetLayout = {
      ...layout, ...sampleCamera(layout, layout.cameraPath ?? cameraPreset(layout), time, seconds, "", false, false),
      bike: [base[0] + m.x, base[1] + m.y], bikeYaw: (layout.bikeYaw ?? 0) + m.yaw,
      bikeLift: (layout.bikeLift ?? layout.bikeGround ?? 0) + m.z,
    };
    const productPoints: P3[] = [];
    if (layout.bike && product) for (const x of [-dims.length / 2, dims.length / 2]) {
      for (const y of [0, dims.height]) for (const z of [-dims.width / 2, dims.width / 2]) {
        const [worldX, up, south] = productPoint(pose, [x, y, z]);
        productPoints.push([worldX, -south, up]);
      }
    }
    const people = figuresOf(layout).flatMap((f): P3[] => {
      const fm = motion(`figure:${f.id}`);
      const h = f.h ?? (f.kind === "adult" ? 1.75 : 0.95);
      const rider = f.onProduct && !!layout.bike;
      const x = base[0] + (rider ? m.x : f.dx + fm.x);
      const y = base[1] + (rider ? m.y : f.dy + fm.y);
      const lift = rider ? pose.bikeLift ?? 0 : (f.lift ?? 0) + fm.z;
      const height = h * (rider ? 0.9 : f.pose === "sit" ? 0.62 : f.pose === "crouch" ? 0.72 : 1);
      return [-0.12, 0.12].flatMap((dx) => [-0.12, 0.12].flatMap((dy): P3[] =>
        [[x + h * dx, y + h * dy, lift], [x + h * dx, y + h * dy, lift + height]]));
    });
    return { t, product: bounds(pose, productPoints), people: bounds(pose, people) };
  });
}

function boxOf(x: unknown): Box | undefined {
  if (!Array.isArray(x) || x.length !== 4 || !x.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1)) return;
  if (x[0] < x[2] && x[1] < x[3]) return [x[0], x[1], x[2], x[3]];
}

export function stageMeasurementPrompt(samples: StageSample[]) {
  const times = samples.filter((s) => s.product || s.people).map((s) => s.t);
  if (!times.length) return "";
  return `Also add "measurements" to the SAME JSON response for the generated frames at these times (seconds): ${times.join(", ")}. Format: [{"t":0,"product":[left,top,right,bottom],"people":[left,top,right,bottom]}]. Measure the target product and the combined bounds of all intended on-screen people separately. Each coordinate is a fraction from 0 to 1, with origin at top left. Ignore reference images and object shadows. Use null for a subject if hidden, cropped, unclear or absent; never guess.`;
}

export function stageConsistencyIssues(samples: StageSample[], raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const observations = new Map<number, Partial<Record<Subject, Box>>>();
  for (const row of raw) {
    if (!row || typeof row.t !== "number" || !Number.isFinite(row.t) || observations.has(row.t)) continue;
    observations.set(row.t, { product: boxOf(row.product), people: boxOf(row.people) });
  }
  const issues: string[] = [];
  const time = (t: number) => samples.length > 1 ? `第 ${t} 秒，` : "";
  for (const subject of Object.keys(subjects) as Subject[]) {
    const pairs = samples.flatMap((s) => {
      const want = s[subject], got = observations.get(s.t)?.[subject];
      return want && got ? [{ t: s.t, want, got }] : [];
    });
    for (const check of ["位置", "大小"] as const) {
      const bad = pairs.find(({ want, got }) => check === "位置"
        ? center(want).some((value, axis) => Math.abs(value - center(got)[axis]) >= 0.16)
        : Math.max(extent(want), extent(got)) / Math.min(extent(want), extent(got)) >= 1.45);
      if (bad) issues.push(`与三维摆位不一致：${time(bad.t)}${subjects[subject]}的${check}偏差较大。请先核对摆位，再决定是否重做。`);
    }
    const start = pairs[0];
    if (start && pairs.slice(1).some(({ want, got }) => {
      const travel = center(want).map((value, axis) => value - center(start.want)[axis]);
      const observed = center(got).map((value, axis) => value - center(start.got)[axis]);
      return travel.some((value, axis) => Math.abs(value - observed[axis]) >= 0.2)
        || Math.abs(Math.log((extent(got) / extent(start.got)) / (extent(want) / extent(start.want)))) >= Math.log(1.5);
    })) {
      issues.push("与三维摆位不一致：画面移动或远近变化与预览差异较大。请核对运镜和人物、产品的动作，再决定是否重做。");
    }
  }
  return [...new Set(issues)];
}
