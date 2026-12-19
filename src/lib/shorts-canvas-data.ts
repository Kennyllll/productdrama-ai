import type { GenJob, ShortVideo } from "@/lib/shorts";
import { portraitFor } from "@/lib/families";
import { castOf } from "@/lib/families-repo";
import { productPhotos } from "@/lib/product-photos";
import { findLocalProject, listAssets } from "@/lib/repo";
import { videoTheme } from "@/lib/shorts";
import { mergeCanvas, type CanvasFamily, type CanvasScene, type CanvasState } from "@/lib/shorts-canvas";
import { listScenes } from "@/lib/shorts-scenes-repo";
import type { Scene } from "@/lib/shorts-scenes";

export type CanvasData = {
  initial: CanvasState;
  product: { name: string; img: string | null };
  families: CanvasFamily[];
  scenes: CanvasScene[];
  library: CanvasScene[];
};

const sceneCard = (scene: Scene): CanvasScene => {
  const ref = [...scene.versions].reverse().find((version) => version.refJobId)?.refJobId;
  return { id: scene.id, name: scene.name, outdoor: scene.outdoor, img: ref ? `/api/shorts/${ref}` : null };
};

export function loadCanvasData(projectId: string, video: ShortVideo, jobs: GenJob[]): CanvasData {
  const project = findLocalProject(projectId);
  const theme = videoTheme(video).theme;
  const slots = [...new Set(["1", ...Object.keys(video.families ?? {})])].sort();
  const families: CanvasFamily[] = slots.map((slot) => {
    const family = castOf(video.families, Number(slot));
    return {
      slot,
      name: family?.name ?? "没选家庭",
      members: (family?.members ?? []).map((member) => {
        const portrait = portraitFor(member, theme);
        return { name: member.name, age: member.age, img: portrait ? `/api/family-portraits/${family!.id}/${portrait.p.file}` : null };
      }),
    };
  });
  const library = listScenes(projectId).map(sceneCard);
  const used = new Set([
    ...video.shots.map((shot) => shot.scene?.id ?? ""),
    ...(video.canvas?.nodes ?? []).filter((node) => node.kind === "scene").map((node) => node.ref ?? ""),
  ]);
  const scenes = library.filter((scene) => used.has(scene.id));
  const photo = productPhotos(listAssets(projectId))[0];
  const initial = mergeCanvas(video.canvas, {
    shotIds: video.shots.filter((shot) => !shot.hook?.partOf).map((shot) => shot.id),
    frames: Object.fromEntries(
      video.shots.map((shot) => [
        shot.id,
        jobs.filter((job) => job.shotId === shot.id && job.kind === "frame" && job.status === "completed").map((job) => job.id),
      ]),
    ),
    familySlots: slots,
    sceneIds: scenes.map((scene) => scene.id),
  });
  return {
    initial,
    product: { name: project?.name ?? "产品", img: photo ? `/api/assets/${photo.id}` : null },
    families,
    scenes,
    library,
  };
}
