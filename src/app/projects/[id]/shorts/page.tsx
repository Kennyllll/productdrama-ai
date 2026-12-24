import Link from "next/link";
import { notFound } from "next/navigation";
import { NewShortForm } from "@/components/shorts/NewShortForm";
import { ShortSteps } from "@/components/shorts/ShortSteps";
import { Card, PageHeader, Tag } from "@/components/ui";
import { findLocalProject, getProduct, listAssets } from "@/lib/repo";
import { budgetOf, finalSeconds, findTemplate, MAX_USD_PER_SECOND, SHORT_TEMPLATES, shortTemplateDisplay } from "@/lib/shorts";
import { finalPath, listProjectJobs, listShortVideos, shortCheckSpend, toJobView } from "@/lib/shorts-repo";
import { shortSpend } from "@/lib/spend";
import fs from "node:fs";
import path from "node:path";
import { ProductRefs } from "@/components/shorts/ProductRefs";
import { cadDir, getProductModel, modelPrecision } from "@/lib/model-repo";
import { listTemplates } from "@/lib/shorts-templates-repo";
import { listFamilies } from "@/lib/families-repo";
import { productGapsOf } from "@/lib/product-readiness-repo";
import { loadKit } from "@/lib/product-kit";

export const dynamic = "force-dynamic";

export default async function ShortsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = findLocalProject(id);
  if (!project) notFound();
  const product = getProduct(id);
  const photos = listAssets(id).filter((a) => a.kind === "product_photo" || a.kind === "white_photo").length;
  const model = getProductModel(id);
  const refUrls = ["ref-front34", "ref-side", "ref-back34"]
    .filter((n) => fs.existsSync(path.join(cadDir(id), "short-refs", `${n}.png`)))
    .map((n) => `/api/cad/${id}?f=short-refs/${n}.png&t=${Math.round(fs.statSync(path.join(cadDir(id), "short-refs", `${n}.png`)).mtimeMs)}`);
  const videos = listShortVideos(id);
  const jobs = listProjectJobs(id).map(toJobView);
  const spending = videos.map((v) => shortSpend(jobs.filter((j) => j.videoId === v.id), shortCheckSpend(v)));
  const total = spending.reduce((sum, usd) => sum + usd, 0);

  return (
    <>
      <PageHeader
        title="开始做短片"
        description="新建一条打开画布，或者接着做已有短片。已经导出的成片可以直接下载。"
      />
      <div className="mb-4"><ShortSteps current={2} /></div>
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Card title={`这个产品的视频（${videos.length}）`} className="self-start" aside={<span className="text-xs text-neutral-400">这些视频共花 ${total.toFixed(2)}</span>}>
          {videos.length === 0 ? (
            <p className="py-6 text-center text-sm text-neutral-400">还没有短视频。在右边选模板和家庭，点「新建」。</p>
          ) : (
            <ul className="space-y-2">
              {videos.map((v, i) => {
                const secs = finalSeconds(v);
                const spent = spending[i];
                const per = secs ? spent / secs : 0;
                const accepted = v.shots.filter((s) => s.stage === "accepted").length;
                return (
                  <li key={v.id} className="flex flex-wrap items-center gap-2">
                    <Link href={`/projects/${id}/shorts/${v.id}`} className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 p-3 hover:border-amber-400/50">
                      <div>
                        <p className="font-medium text-white">{v.title}</p>
                        <p className="text-xs text-neutral-400">
                          {shortTemplateDisplay(findTemplate(v.templateId)).label} · {v.shots.length} 镜 / {secs} 秒 · 已采用 {accepted}/{v.shots.length} · {v.resolution}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-neutral-300">
                          ${spent.toFixed(2)} / ${budgetOf(v).toFixed(2)}
                        </span>
                        <span title={`成片每秒花费上限 $${MAX_USD_PER_SECOND}（含重做和废片）`}><Tag tone={per > MAX_USD_PER_SECOND ? "rose" : "neutral"}>每秒 ${per.toFixed(2)}{per > MAX_USD_PER_SECOND ? " · 超上限" : ""}</Tag></span>
                        {fs.existsSync(finalPath(v)) ? <Tag tone="amber">已出成片</Tag> : null}
                      </div>
                    </Link>
                    {fs.existsSync(finalPath(v)) ? <a href={`/api/shorts/${v.id}?final=1`} download className="rounded-lg bg-amber-300 px-3 py-2 text-sm font-semibold text-neutral-950">下载成片</a> : null}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <div className="space-y-4">
          <Card title="新建短视频">
            {photos === 0 && modelPrecision(model) !== "exact" ? (
              <p className="mb-3 rounded-lg border border-amber-400/40 bg-amber-400/10 p-2 text-xs text-amber-200">
                这个产品还没有实物照：拍到车侧面、45° 的镜头出不了首帧。先去
                <Link href={`/projects/${id}/product`} className="mx-1 underline">产品资料</Link>
                上传左右两侧或 45° 的实物照（免费）。
              </p>
            ) : null}
            <NewShortForm
              gaps={productGapsOf(id)}
              colors={loadKit(id).colors}
              projectId={id}
              templates={SHORT_TEMPLATES.map((t) => ({ id: t.id, ...shortTemplateDisplay(t), needsPackaging: Boolean(t.needsPackaging) }))}
              saved={listTemplates().map((t) => ({ id: t.id, name: t.name, v: t.v, theme: t.theme, themeText: t.themeText, shots: t.shots.length, fromProduct: t.fromProduct, needsPackaging: Boolean(findTemplate(t.baseTemplateId).needsPackaging) }))}
              hasPackaging={listAssets(id).some((a) => a.kind === "packaging_photo")}
              families={listFamilies().map((f) => ({ id: f.id, name: f.name, who: f.members.map((m) => m.name).join("、") }))}
            />
          </Card>
          <Card title="产品资料">
            <p className="text-sm text-neutral-300">{product?.name || "未填写产品名称"}</p>
            <p className="mt-1 text-xs text-neutral-400">产品照 {photos} 张，出图时用来保持车的外形、颜色和 Logo。</p>
            <ProductRefs projectId={id} modelUrl={model ? `/api/models/${model.id}` : null} urls={refUrls} />
            <Link href={`/projects/${id}/product`} className="mt-2 inline-block text-xs text-amber-300 hover:underline">
              编辑产品资料 →
            </Link>
          </Card>
        </div>
      </div>
    </>
  );
}
