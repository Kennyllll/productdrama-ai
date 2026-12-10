import fs from "node:fs";
import { notFound } from "next/navigation";
import { ShotCanvas, type CanvasFamily, type CanvasScene } from "@/components/shorts/ShotCanvas";
import { castOf } from "@/lib/families-repo";
import { portraitFor } from "@/lib/families";
import { productPhotos } from "@/lib/product-photos";
import { findLocalProject, listAssets } from "@/lib/repo";
import { videoTheme } from "@/lib/shorts";
import { mergeCanvas } from "@/lib/shorts-canvas";
import { finalPath, getShortVideo, listJobs, toJobView } from "@/lib/shorts-repo";
import { listScenes } from "@/lib/shorts-scenes-repo";
import type { Scene } from "@/lib/shorts-scenes";

export const dynamic = "force-dynamic";

const sceneCard = (sc: Scene): CanvasScene => {
  const ref = [...sc.versions].reverse().find((x) => x.refJobId)?.refJobId;
  return { id: sc.id, name: sc.name, outdoor: sc.outdoor, img: ref ? `/api/shorts/${ref}` : null };
};

export default async function ShortCanvasPage({ params }: { params: Promise<{ id: string; videoId: string }> }) {
  const { id, videoId } = await params;
  const project = findLocalProject(id);
  const v = getShortVideo(videoId);
  if (!project || !v || v.projectId !== id) notFound();
  const jobs = listJobs(videoId).map(toJobView);
  const theme = videoTheme(v).theme;
  const slots = [...new Set(["1", ...Object.keys(v.families ?? {}), ...v.shots.map((s) => String(s.family ?? 1))])].sort();
  const families: CanvasFamily[] = slots.map((slot) => {
    const f = castOf(v.families, Number(slot));
    return {
      slot,
      name: f?.name ?? "没选家庭",
      members: (f?.members ?? []).map((m) => {
        const p = portraitFor(m, theme);
        return { name: m.name, age: m.age, img: p ? `/api/family-portraits/${f!.id}/${p.p.file}` : null };
      }),
    };
  });
  const library = listScenes(id);
  const used = new Set([...v.shots.map((s) => s.scene?.id ?? ""), ...(v.canvas?.nodes ?? []).filter((n) => n.kind === "scene").map((n) => n.ref ?? "")]);
  const scenes = library.filter((sc) => used.has(sc.id)).map(sceneCard);
  const photo = productPhotos(listAssets(id))[0];
  let finalAt: string | null = null;
  try {
    finalAt = fs.statSync(finalPath(v)).mtime.toISOString();
  } catch {
    finalAt = null;
  }
  const canvas = mergeCanvas(v.canvas, {
    shotIds: v.shots.filter((s) => !s.hook?.partOf).map((s) => s.id),
    frames: Object.fromEntries(v.shots.map((s) => [s.id, jobs.filter((j) => j.shotId === s.id && j.kind === "frame" && j.status === "completed").map((j) => j.id)])),
    familySlots: slots,
    sceneIds: scenes.map((s) => s.id),
  });
  return (
    <ShotCanvas
      video={v}
      jobs={jobs}
      initial={canvas}
      product={{ name: project.name, img: photo ? `/api/assets/${photo.id}` : null }}
      families={families}
      scenes={scenes}
      library={library.map(sceneCard)}
      finalUrl={finalAt ? `/api/shorts/${v.id}?final=1&t=${encodeURIComponent(finalAt)}` : null}
    />
  );
}
