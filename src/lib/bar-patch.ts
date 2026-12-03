// 只重画车把：按量出来的握把位置裁一块交给出图 AI，画完贴回原图，其余像素不动
import sharp from "sharp";
import type { Pt } from "@/lib/handlebar-measure";

export interface PatchBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface BarPatchPlan {
  box: PatchBox;
  /** 发给出图 AI 的尺寸（Seedream 4.5 至少约 370 万像素） */
  size: { width: number; height: number };
  /** 裁出来的这一块里：两个握把、立管该接的点（0–1，左上角起） */
  gripL: Pt;
  gripR: Pt;
  joint: Pt;
}

const MIN_PIXELS = 2560 * 1440;
const MAX_SIDE = 4096;

/** points = 看图 AI 每遍标的 [握把, 握把, 接头]（0–1）；expected = 3D 算出的接头位置（0 = 画面左边握把） */
export function barPatchPlan(W: number, H: number, points: Pt[][], expected: number): BarPatchPlan | null {
  const runs = points.filter((p) => p.length >= 2);
  if (!runs.length || !Number.isFinite(expected) || W <= 0 || H <= 0) return null;
  const avg = (f: (p: Pt[]) => Pt): Pt => {
    const xs = runs.map(f);
    return [xs.reduce((n, p) => n + p[0], 0) / xs.length, xs.reduce((n, p) => n + p[1], 0) / xs.length];
  };
  const L = avg((p) => (p[0][0] <= p[1][0] ? p[0] : p[1]));
  const R = avg((p) => (p[0][0] <= p[1][0] ? p[1] : p[0]));
  const lx = L[0] * W, ly = L[1] * H, rx = R[0] * W, ry = R[1] * H;
  const len = Math.hypot(rx - lx, ry - ly);
  if (len < 8) return null;
  const cx = (lx + rx) / 2, cy = (ly + ry) / 2;
  // 两边各留出握把外 0.3 根横杆长，往上留出手，往下留出一截立管
  const x0 = Math.max(0, Math.round(cx - len * 0.8));
  const x1 = Math.min(W, Math.round(cx + len * 0.8));
  const y0 = Math.max(0, Math.round(cy - len * 0.4));
  const y1 = Math.min(H, Math.round(cy + len * 0.6));
  const box = { left: x0, top: y0, width: x1 - x0, height: y1 - y0 };
  if (box.width < 16 || box.height < 16) return null;
  const k = Math.min(MAX_SIDE / box.width, MAX_SIDE / box.height, Math.max(1, Math.sqrt(MIN_PIXELS / (box.width * box.height))));
  const r16 = (n: number) => Math.max(16, Math.round(n / 16) * 16);
  let width = r16(box.width * k), height = r16(box.height * k);
  while (width * height < MIN_PIXELS && width + 16 <= MAX_SIDE && height + 16 <= MAX_SIDE) {
    width += 16;
    height = r16((width * box.height) / box.width);
  }
  const at = (x: number, y: number): Pt => [(x - x0) / box.width, (y - y0) / box.height];
  return { box, size: { width, height }, gripL: at(lx, ly), gripR: at(rx, ry), joint: at(lx + (rx - lx) * expected, ly + (ry - ly) * expected) };
}

export function barPatchPrompt(plan: BarPatchPlan, product: string): string {
  const pct = (n: number) => Math.round(n * 100);
  return [
    `Image 1 is a close-up crop of a real phone photo: a person's hands holding the T-shaped handlebar of a ${product || "kids tricycle"}.`,
    "In image 1 the stem joins the crossbar off-center, so one side of the handlebar is longer than the other. That is wrong.",
    "Image 2 shows the real handlebar: the stem meets the crossbar exactly at its middle, both halves the same length.",
    `Repaint only the handlebar so it is correct: keep both grips and both hands exactly where they are (left grip about ${pct(plan.gripL[0])}% from the left edge, right grip about ${pct(plan.gripR[0])}%); the stem meets the crossbar at about ${pct(plan.joint[0])}% from the left edge, ${pct(plan.joint[1])}% from the top.`,
    "The crossbar stays straight and level as in image 1. The stem keeps the same color, thickness and bend as in image 2 and keeps leaving the bottom edge of image 1 where it does now.",
    "Everything else stays identical to image 1: hands, fingers, sleeves, background, light, colors, focus, noise and camera angle. Same framing and size as image 1. No text, no new objects.",
  ].join("\n");
}

/** 把画好的一块贴回原图：边缘羽化，避免接缝 */
export async function pasteBarPatch(base: Buffer, patch: Buffer, box: PatchBox): Promise<Buffer> {
  const { width, height } = box;
  const f = Math.max(4, Math.round(Math.min(width, height) * 0.08));
  const raw = Buffer.alloc(width * height);
  for (let y = f; y < height - f; y++) raw.fill(255, y * width + f, y * width + width - f);
  const mask = await sharp(raw, { raw: { width, height, channels: 1 } }).blur(f / 2).extractChannel(0).raw().toBuffer();
  const piece = await sharp(patch)
    .resize(width, height, { fit: "fill" })
    .removeAlpha()
    .joinChannel(mask, { raw: { width, height, channels: 1 } })
    .png()
    .toBuffer();
  return sharp(base).composite([{ input: piece, left: box.left, top: box.top }]).png().toBuffer();
}
