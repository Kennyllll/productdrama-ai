import type { SetLayout } from "@/lib/production-repo";
import { cameraPreset, rebaseCameraPath, sampleCamera } from "@/lib/camera-path";
import { productProxySize } from "@/lib/scene-motion";
import { lowerProductFrame, productPresentation } from "@/lib/shorts-set";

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

export function noviceCameraPreset(layout: SetLayout, move: NonNullable<SetLayout["move"]>, length: number, height: number, width: number) {
  for (const scale of [1, 0.75, 0.5, 0.25, 0]) {
    const path = cameraPreset(layout, scale === 0 && move.kind === "lower" && layout.camPos[2] < 0.1
      ? { kind: "static", amount: 0 }
      : { ...move, amount: move.amount * scale });
    if (Array.from({ length: 17 }, (_, i) => sampleCamera(layout, path, i / 16, 4, "", false, false)).every((pose) => {
      const fit = productPresentation({ ...layout, ...pose }, length, height, width);
      return fit.safe && fit.large;
    })) return path;
  }
  return cameraPreset(layout, move);
}
