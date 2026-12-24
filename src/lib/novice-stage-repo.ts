import fs from "node:fs";
import { Box3, Matrix4, Quaternion, Vector3 } from "three";
import { castOf } from "@/lib/families-repo";
import { filmerId, memberKind } from "@/lib/families";
import { estimateRig, rideKindOf } from "@/lib/figures";
import { getProductModel, modelFor, modelPath, type ProductModel } from "@/lib/model-repo";
import { noviceProductDimensions } from "@/lib/novice-framing";
import { noviceStageItems, noviceStageLayout } from "@/lib/novice-stage";
import { getRig } from "@/lib/product-rig-repo";
import { getProduct } from "@/lib/repo";
import type { Scene } from "@/lib/shorts-scenes";
import { legacyShotScene, versionOf } from "@/lib/shorts-scenes-repo";
import { videoTheme, type ShortShot, type ShortVideo } from "@/lib/shorts";

type GlbNode = { mesh?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] };
type ModelDimensions = { length: number; height: number; width: number };
const dimensionsCache = new Map<string, { stamp: number; dimensions?: ModelDimensions }>();
function modelDimensions(model: ProductModel): ModelDimensions | undefined {
  const file = modelPath(model);
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat) return undefined;
  const cached = dimensionsCache.get(file);
  if (cached?.stamp === stat.mtimeMs) return cached.dimensions;
  let dimensions: ModelDimensions | undefined;
  const fd = fs.openSync(file, "r");
  try {
    const head = Buffer.alloc(20);
    if (fs.readSync(fd, head, 0, 20, 0) !== 20 || head.toString("ascii", 0, 4) !== "glTF" || head.toString("ascii", 16, 20) !== "JSON") return;
    const bytes = head.readUInt32LE(12);
    if (bytes > 16 * 1024 * 1024 || bytes + 20 > stat.size) return;
    const body = Buffer.alloc(bytes);
    if (fs.readSync(fd, body, 0, bytes, 20) !== bytes) return;
    const gltf: { scene?: number; scenes?: { nodes?: number[] }[]; nodes?: GlbNode[];
      meshes?: { primitives: { attributes: { POSITION: number } }[] }[];
      accessors?: { min?: number[]; max?: number[] }[] } = JSON.parse(body.toString("utf8"));
    const box = new Box3();
    const visit = (i: number, parent: Matrix4, depth: number) => {
      const n = gltf.nodes?.[i];
      if (!n || depth > 100) return;
      const local = n.matrix ? new Matrix4().fromArray(n.matrix) : new Matrix4().compose(
        new Vector3().fromArray(n.translation ?? [0, 0, 0]), new Quaternion().fromArray(n.rotation ?? [0, 0, 0, 1]),
        new Vector3().fromArray(n.scale ?? [1, 1, 1]));
      const world = new Matrix4().multiplyMatrices(parent, local);
      for (const primitive of n.mesh == null ? [] : gltf.meshes?.[n.mesh]?.primitives ?? []) {
        const a = gltf.accessors?.[primitive.attributes.POSITION];
        if (a?.min && a.max) box.union(new Box3(new Vector3().fromArray(a.min), new Vector3().fromArray(a.max)).applyMatrix4(world));
      }
      for (const child of n.children ?? []) visit(child, world, depth + 1);
    };
    for (const root of gltf.scenes?.[gltf.scene ?? 0]?.nodes ?? []) visit(root, new Matrix4(), 0);
    const { x, y, z } = box.getSize(new Vector3());
    if ([x, y, z].every((v) => Number.isFinite(v) && v > 0.01 && v < 20)) dimensions = { length: x, height: y, width: z };
    dimensionsCache.set(file, { stamp: stat.mtimeMs, dimensions });
    return dimensions;
  } catch { return undefined; }
  finally { fs.closeSync(fd); }
}

export function noviceStageConfig(v: ShortVideo) {
  const base = getProductModel(v.projectId);
  const model = modelFor(v.projectId, v.colorId);
  const product = getProduct(v.projectId);
  const size = product?.bible.find((field) => field.key === "size")?.value;
  const rideKind = rideKindOf(product?.rideKind, product?.category);
  const savedRig = base && getRig(base.id);
  const dimensions = (model && modelDimensions(model)) || noviceProductDimensions(size, model, savedRig?.gripY);
  const rig = savedRig ?? estimateRig(dimensions.length, dimensions.width, dimensions.height, rideKind);
  return { model, size, rideKind, rig, ...dimensions };
}

export function stageNoviceShot(v: ShortVideo, shot: ShortShot, index: number, scenes: Scene[], config: ReturnType<typeof noviceStageConfig>) {
  if (shot.hook?.scene === "car" || shot.hook?.selfie) return null;
  const members = castOf(v.families, shot.family ?? 1)?.members ?? [];
  const filming = shot.noviceCast === undefined ? filmerId(v, shot, members) : members.find((m) => memberKind(m) === "adult" && !shot.noviceCast?.some((entry) => entry.id === m.id))?.id;
  const offCamera = members.filter((m) => m.id === filming);
  const cast = members.filter((m) => m.id !== filming).map((m) => ({ ...m, kind: memberKind(m), h: m.heightCm / 100 }));
  const sh = shot.scene ?? legacyShotScene(scenes, v.room, videoTheme(v).theme);
  const sc = scenes.find((s) => s.id === sh.id) ?? scenes[0];
  const items = v.studioProductOnly ? [] : noviceStageItems(versionOf(sc, sh.v).items, sh.theme, shot.description);
  return noviceStageLayout(shot, index, { ...config, items, cast, offCamera, studio: Boolean(v.studioProductOnly) });
}
