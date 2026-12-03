// 只重画车把：按量出来的握把位置裁一块，用遮罩擦掉横杆中段和立管上半截交给出图 AI 重画，画完只把擦掉的地方贴回原图
import sharp from "sharp";
import type { Pt } from "@/lib/handlebar-measure";

export interface PatchBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 裁出来的这一块里要重画的地方（0–1，左上角起） */
export interface MaskRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface BarPatchPlan {
  box: PatchBox;
  /** 发给出图 AI 的尺寸（fal 按百万像素收费：不超过 1 百万像素） */
  size: { width: number; height: number };
  /** 裁出来的这一块里：两个握把、立管该接的点（0–1，左上角起） */
  gripL: Pt;
  gripR: Pt;
  joint: Pt;
  /** 遮罩：横杆中段（从图里现在的接头到该接的地方，两边各多擦一点）+ 立管上半截；握把和手不擦 */
  mask: MaskRect;
}

export const PATCH_MAX_PIXELS = 1_000_000;

const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));

/** points = 看图 AI 每遍标的 [握把, 握把, 接头]（0–1）；expected = 3D 算出的接头位置（0 = 画面左边握把）；seen = 图里现在的接头位置 */
export function barPatchPlan(W: number, H: number, points: Pt[][], expected: number, seen = expected): BarPatchPlan | null {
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
  const k = Math.sqrt(PATCH_MAX_PIXELS / (box.width * box.height));
  const f16 = (n: number) => Math.max(16, Math.floor(n / 16) * 16);
  const size = { width: f16(box.width * k), height: f16(box.height * k) };
  const at = (x: number, y: number): Pt => [(x - x0) / box.width, (y - y0) / box.height];
  const along = (t: number) => at(lx + (rx - lx) * t, ly + (ry - ly) * t);
  const a = along(clamp(Math.min(seen, expected) - 0.12, 0.15, 0.85));
  const b = along(clamp(Math.max(seen, expected) + 0.12, 0.15, 0.85));
  const up = (len * 0.1) / box.height, down = (len * 0.3) / box.height;
  const mask = {
    x0: clamp(Math.min(a[0], b[0]), 0, 1),
    x1: clamp(Math.max(a[0], b[0]), 0, 1),
    y0: clamp(Math.min(a[1], b[1]) - up, 0, 1),
    y1: clamp(Math.max(a[1], b[1]) + down, 0, 1),
  };
  return { box, size, gripL: at(lx, ly), gripR: at(rx, ry), joint: along(expected), mask };
}

export function barPatchPrompt(plan: BarPatchPlan, product: string): string {
  const pct = (n: number) => Math.round(n * 100);
  return [
    `Close-up of a real phone photo: a person's hands holding the T-shaped handlebar of a ${product || "kids tricycle"}. Fill only the masked area with the handlebar.`,
    `The crossbar is one straight, level tube that continues between the two hands. The stem rises from the part below the mask and joins the crossbar exactly at its middle, about ${pct(plan.joint[0])}% from the left edge of the image, so both halves of the crossbar are the same length.`,
    "The stem and crossbar have the same color, material, thickness and bend as the handlebar in the reference image.",
    "Match the light, shadows, focus and phone-camera noise of the rest of the photo. No text, no new objects, no extra parts.",
  ].join("\n");
}

/** 单通道遮罩：rect 里是 255，grow 往外扩（占宽高的比例），blur 是羽化像素 */
async function rectMask(width: number, height: number, r: MaskRect, grow: number, blur: number): Promise<Buffer> {
  const gx = grow * width, gy = grow * height;
  const xa = clamp(Math.round(r.x0 * width - gx), 0, width), xb = clamp(Math.round(r.x1 * width + gx), 0, width);
  const ya = clamp(Math.round(r.y0 * height - gy), 0, height), yb = clamp(Math.round(r.y1 * height + gy), 0, height);
  const raw = Buffer.alloc(width * height);
  for (let y = ya; y < yb; y++) raw.fill(255, y * width + xa, y * width + xb);
  const img = sharp(raw, { raw: { width, height, channels: 1 } });
  return (blur >= 0.3 ? img.blur(blur) : img).extractChannel(0).raw().toBuffer();
}

/** 发给出图 AI 的遮罩图：白 = 重画，黑 = 不动 */
export async function barMaskPng(plan: BarPatchPlan): Promise<Buffer> {
  const { width, height } = plan.size;
  const m = await rectMask(width, height, plan.mask, 0, 0);
  return sharp(m, { raw: { width, height, channels: 1 } }).png().toBuffer();
}

/** 把画好的一块贴回原图：有遮罩时只贴遮罩里（边缘羽化），没有时整块贴、四边羽化 */
export async function pasteBarPatch(base: Buffer, patch: Buffer, box: PatchBox, mask?: MaskRect): Promise<Buffer> {
  const { width, height } = box;
  const f = Math.max(4, Math.round(Math.min(width, height) * 0.08));
  let alpha: Buffer;
  if (mask) alpha = await rectMask(width, height, mask, 0.02, Math.max(2, f / 4));
  else {
    const raw = Buffer.alloc(width * height);
    for (let y = f; y < height - f; y++) raw.fill(255, y * width + f, y * width + width - f);
    alpha = await sharp(raw, { raw: { width, height, channels: 1 } }).blur(f / 2).extractChannel(0).raw().toBuffer();
  }
  // sharp 先 joinChannel 再 resize：要先缩好，再接上透明通道
  const sized = await sharp(patch).resize(width, height, { fit: "fill" }).removeAlpha().png().toBuffer();
  const piece = await sharp(sized)
    .joinChannel(alpha, { raw: { width, height, channels: 1 } })
    .png()
    .toBuffer();
  return sharp(base).composite([{ input: piece, left: box.left, top: box.top }]).png().toBuffer();
}
