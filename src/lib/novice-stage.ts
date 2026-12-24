import { castLayout, fillActions, ownText, seatsOf, type CastMember } from "@/lib/auto-cast";
import { autoStage } from "@/lib/auto-stage";
import { sampleCamera } from "@/lib/camera-path";
import { nameRoles } from "@/lib/families";
import { autoFrameNovice, noviceCameraPreset, restNoviceBalanceBike } from "@/lib/novice-framing";
import { autoLayout, BACK_CAM, productPresentation } from "@/lib/shorts-set";
import type { ShortShot } from "@/lib/shorts";
import type { ProductRig, RideKind } from "@/lib/figures";
import { activeItems, type SceneItem } from "@/lib/shorts-scenes";
import { noviceCameraOf, noviceCameraText } from "@/lib/novice-draft";
import { noviceStagePose, repairNoviceGrip } from "@/lib/novice-contact";
import { unsupportedBalanceBike } from "@/lib/stage-rules";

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
  const camera = noviceCameraOf(shot.camera);
  const seed = autoLayout({ ...shot, camera: noviceCameraText(camera) }, index, true);
  const noProduct = shot.endCard || /^\s*(无产品|没有产品|不出现产品)/.test(shot.productNote);
  const selected = shot.noviceCast;
  const story = nameRoles(shot.description, [...cast, ...offCamera]);
  const people = selected ? cast.filter((m) => selected.some((entry) => entry.id === m.id)) : cast;
  const explicit = selected?.some((entry) => entry.action);
  const text = explicit ? people.map((m) => `${m.name} ${selected?.find((entry) => entry.id === m.id)?.action || ownText(story, m.name, [...cast, ...offCamera]) || "站在产品旁看产品"}`).join("。")
    : selected ? `${story}。${people.filter((m) => !story.toLowerCase().includes(m.name.toLowerCase())).map((m) => `${m.name} 站在产品旁看产品`).join("。")}` : story;
  const initial = { ...seed, bike: noProduct ? undefined : seed.bike, figure: false };
  const casted = fillActions(castLayout(initial, text, people, length, seatsOf(items), [...offCamera, ...cast.filter((m) => !people.includes(m))]), text, people, offCamera);
  const figures = (casted.figures ?? []).map((figure) => {
    if (!figure.onProduct || (rideKind !== "other" && !noProduct)) return figure;
    return { ...figure, pose: "stand" as const, onProduct: false, dx: width / 2 + 0.28 };
  });
  const posed = { ...casted, figures, figure: figures.length > 0 };
  const { layout } = autoStage(posed, { rig, len: length, width, height, items, members: cast,
    noProduct: Boolean(noProduct), close: false, backCam: BACK_CAM.test(shot.camera), keepStoryPose: true });
  const contacted = rideKind === "other" ? layout : repairNoviceGrip(layout, rig, [length, height, width]);
  const grounded = rideKind === "balance" && unsupportedBalanceBike(noviceStagePose(contacted), rig, items)
    ? { ...contacted, ...restNoviceBalanceBike({ ...contacted, figures: [], figure: false }, width), figures: contacted.figures, figure: contacted.figure }
    : contacted;
  const distance = { 特写: 0.9, 近景: 1.02, 中景: undefined, 全景: 1.8 }[camera.size];
  const elevation = camera.angle === "低机位" || camera.angle === "俯拍" ? seed.camPos[2] : undefined;
  const framed = autoFrameNovice(camera.size === "全景" ? { ...grounded, lens: Math.max(52, grounded.lens) } : grounded,
    length, height, width, items, !studio || figures.length > 0, distance, elevation);
  const move = { kind: camera.move, amount: camera.move === "static" ? 0 : camera.move === "handheld" ? 0.3 : 0.5 };
  const cameraPath = noviceCameraPreset(framed, move, length, height, width);
  const rider = framed.figures?.some((f) => f.onProduct);
  const front = (framed.bikeYaw ?? 0) * Math.PI / 180;
  const sceneMotion = framed.bike && (rider && /(?:向前短骑|骑一|骑过|\brides?\b)/i.test(text) || /推(?:着|动|出)?(?:平衡车|自行车|三轮车|车|产品)/.test(text))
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
