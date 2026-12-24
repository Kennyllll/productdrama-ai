import { castLayout, fillActions, seatsOf, type CastMember } from "@/lib/auto-cast";
import { autoStage } from "@/lib/auto-stage";
import { sampleCamera } from "@/lib/camera-path";
import { nameRoles } from "@/lib/families";
import { autoFrameNovice, noviceCameraPreset, restNoviceBalanceBike } from "@/lib/novice-framing";
import { autoLayout, BACK_CAM, productPresentation } from "@/lib/shorts-set";
import type { ShortShot } from "@/lib/shorts";
import type { ProductRig, RideKind } from "@/lib/figures";
import { activeItems, type SceneItem } from "@/lib/shorts-scenes";

export const NOVICE_AUTO_STAGE = "已自动摆好";

export function noviceStageItems(items: SceneItem[], theme: string, description: string) {
  const includesToys = /玩具|皮球|\btoys?\b/i.test(description);
  return activeItems(items, theme).filter((item) => item.type !== "toy" || Boolean(item.note?.trim()) ||
    Boolean(item.theme && item.theme !== "none") || includesToys);
}

export function noviceStageLayout(shot: ShortShot, index: number, {
  cast, offCamera, items, rig, rideKind, length, width, height, studio,
}: {
  cast: CastMember[]; offCamera: { name: string }[]; items: SceneItem[]; rig: ProductRig;
  rideKind: RideKind; length: number; width: number; height: number; studio: boolean;
}) {
  const seed = autoLayout(shot, index);
  const noProduct = shot.endCard || /^\s*(无产品|没有产品|不出现产品)/.test(shot.productNote);
  const text = nameRoles(shot.description, [...cast, ...offCamera]);
  const initial = { ...seed, bike: noProduct ? undefined : seed.bike, figure: false };
  const casted = fillActions(castLayout(initial, text, cast, length, seatsOf(items), offCamera), text, cast, offCamera);
  const figures = (casted.figures ?? []).map((figure) => {
    if (!figure.onProduct || (rideKind !== "other" && !noProduct)) return figure;
    return { ...figure, pose: "stand" as const, onProduct: false, dx: width / 2 + 0.28 };
  });
  const posed = { ...casted, figures, figure: figures.length > 0 };
  const { layout } = autoStage(posed, { rig, len: length, width, height, items, members: cast,
    noProduct: Boolean(noProduct), close: false, backCam: BACK_CAM.test(shot.camera) });
  const grounded = rideKind === "balance" && !figures.length ? restNoviceBalanceBike(layout, width) : layout;
  const framed = autoFrameNovice(grounded, length, height, width, items, !studio || figures.length > 0);
  const move = seed.move ?? { kind: "static" as const, amount: 0 };
  const cameraPath = noviceCameraPreset(framed, move, length, height, width);
  const rider = framed.figures?.some((f) => f.onProduct);
  const front = (framed.bikeYaw ?? 0) * Math.PI / 180;
  const sceneMotion = rider && framed.bike && /(?:向前短骑|骑一|骑过|\brides?\b)/i.test(text)
    ? [0.18, 0.09].map((distance) => ({
      x: -Math.sin(front) * distance, y: Math.cos(front) * distance,
    })).find(({ x, y }) => {
      const [bx, by] = framed.bike!;
      return [0, 0.25, 0.5, 0.75, 1].every((time) => {
        const camera = sampleCamera(framed, cameraPath, time, shot.useSeconds, shot.id, false, false);
        const fit = productPresentation({ ...framed, ...camera, bike: [bx + x * time, by + y * time] }, length, height, width);
        return fit.safe && fit.large;
      });
    }) : undefined;
  return {
    ...framed, move, cameraPath, source: NOVICE_AUTO_STAGE,
    sceneMotion: sceneMotion ? [{ target: "product", keys: [
      { time: 0, x: 0, y: 0, z: 0, yaw: 0 },
      { time: 1, ...sceneMotion, z: 0, yaw: 0 },
    ] }] : [],
  };
}
