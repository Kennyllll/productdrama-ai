import { castOf } from "@/lib/families-repo";
import { filmerId, memberKind } from "@/lib/families";
import { estimateRig, rideKindOf } from "@/lib/figures";
import { getProductModel, modelFor } from "@/lib/model-repo";
import { noviceProductDimensions } from "@/lib/novice-framing";
import { noviceStageItems, noviceStageLayout } from "@/lib/novice-stage";
import { getRig } from "@/lib/product-rig-repo";
import { getProduct } from "@/lib/repo";
import type { Scene } from "@/lib/shorts-scenes";
import { legacyShotScene, versionOf } from "@/lib/shorts-scenes-repo";
import { videoTheme, type ShortShot, type ShortVideo } from "@/lib/shorts";

export function noviceStageConfig(v: ShortVideo) {
  const base = getProductModel(v.projectId);
  const model = modelFor(v.projectId, v.colorId);
  const product = getProduct(v.projectId);
  const size = product?.bible.find((field) => field.key === "size")?.value;
  const rideKind = rideKindOf(product?.rideKind, product?.category);
  const savedRig = base && getRig(base.id);
  const dimensions = noviceProductDimensions(size, model, savedRig?.gripY);
  const rig = savedRig ?? estimateRig(dimensions.length, dimensions.width, dimensions.height, rideKind);
  return { model, size, rideKind, rig, ...dimensions };
}

export function stageNoviceShot(v: ShortVideo, shot: ShortShot, index: number, scenes: Scene[], config: ReturnType<typeof noviceStageConfig>) {
  if (shot.hook?.scene === "car" || shot.hook?.selfie) return null;
  const members = castOf(v.families, shot.family ?? 1)?.members ?? [];
  const filming = filmerId(v, shot, members);
  const offCamera = members.filter((m) => m.id === filming);
  const cast = members.filter((m) => m.id !== filming).map((m) => ({ ...m, kind: memberKind(m), h: m.heightCm / 100 }));
  const sh = shot.scene ?? legacyShotScene(scenes, v.room, videoTheme(v).theme);
  const sc = scenes.find((s) => s.id === sh.id) ?? scenes[0];
  const items = v.studioProductOnly ? [] : noviceStageItems(versionOf(sc, sh.v).items, sh.theme, shot.description);
  return noviceStageLayout(shot, index, { ...config, items, cast, offCamera, studio: Boolean(v.studioProductOnly) });
}
