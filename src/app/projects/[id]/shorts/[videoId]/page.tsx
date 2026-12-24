import fs from "node:fs";
import { precisionOf } from "@/lib/model-precision";
import { notFound } from "next/navigation";
import { ShortStudio } from "@/components/shorts/ShortStudio";
import { hfPublicInfo } from "@/lib/higgsfield";
import { arkPublicInfo } from "@/lib/ark";
import { aiPublicInfo } from "@/lib/ai/settings";
import { getAdFacts } from "@/lib/ad-facts-repo";
import { productRefFiles } from "@/app/short-actions";
import { getProductModel } from "@/lib/model-repo";
import { loadKit } from "@/lib/product-kit";
import { findLocalProject, getProduct, listAssets } from "@/lib/repo";
import { SHORT_TEMPLATES, shortTemplateDisplay } from "@/lib/shorts";
import { finalPath, getJob, getShortVideo, listJobs, shortCheckSpend, toJobView } from "@/lib/shorts-repo";
import { syncOf } from "@/lib/shorts-sync-state";
import { runningOf } from "@/lib/shorts-runs";
import { castOf, listFamilies } from "@/lib/families-repo";
import { listHooks } from "@/lib/hooks-repo";
import { loadCanvasData } from "@/lib/shorts-canvas-data";

export const dynamic = "force-dynamic";

export default async function ShortVideoPage({ params, searchParams }: { params: Promise<{ id: string; videoId: string }>; searchParams: Promise<{ shot?: string; view?: string }> }) {
  const { id, videoId } = await params;
  const { shot, view } = await searchParams;
  const video = getShortVideo(videoId);
  if (!findLocalProject(id) || !video || video.projectId !== id) notFound();
  const jobs = listJobs(videoId).map(toJobView);
  const canvasData = loadCanvasData(id, video, jobs);
  let finalAt: string | null = null;
  try {
    finalAt = fs.statSync(finalPath(video)).mtime.toISOString();
  } catch {
    finalAt = null;
  }
  const base = getProductModel(id);
  const logo = listAssets(id).find((asset) => asset.kind === "logo");
  return (
    <>
      <ShortStudio
          productNoun={findLocalProject(id)?.name.match(/平衡车|三轮车|滑板车|自行车|扭扭车|学步车|推车/)?.[0] ?? "产品"}
          cast={(castOf(video.families, 1)?.members ?? []).map((m) => ({ id: m.id, name: m.name, age: m.age, role: m.role }))}
        initial={{ video, jobs, checkSpend: shortCheckSpend(video), sync: syncOf(video), running: runningOf(videoId, (id) => getJob(id)?.status === "completed") }}
        templates={SHORT_TEMPLATES.map((t) => ({ id: t.id, label: shortTemplateDisplay(t).label, look: t.look }))}
        hfReady={hfPublicInfo().configured}
        arkReady={arkPublicInfo().configured}
        aiReady={aiPublicInfo().configured}
        adFacts={getAdFacts(id)}
        productPhotos={(await productRefFiles(id, video.colorId)).length}
        kit={loadKit(id)}
        hasBase={!!base}
        model={base ? { precision: precisionOf(base), name: base.originalName } : null}
        families={listFamilies().map((f) => ({ id: f.id, name: f.name }))}
        hookLib={listHooks()}
        finalAt={finalAt}
        initialShot={shot && video.shots.some((s) => s.id === shot) ? shot : null}
        initialView={view === "list" ? "list" : "canvas"}
        canvasData={canvasData}
        brand={{
          asset: logo ? { id: logo.id, name: logo.originalName } : null,
          position: getProduct(id)?.bible.find((field) => field.key === "logo") ?? null,
        }}
      />
    </>
  );
}
