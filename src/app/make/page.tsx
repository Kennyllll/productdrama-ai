import fs from "node:fs";
import Link from "next/link";
import { ModeLink } from "@/components/novice/ModeLink";
import { ProductPicker } from "@/components/novice/ProductPicker";
import { NoviceResults } from "@/components/novice/NoviceResults";
import ShortSetPage from "@/components/shorts/ShortSetPage";
import { noviceHref, noviceStep } from "@/lib/novice-flow";
import { listLocalProjects, listAssets } from "@/lib/repo";
import { modelFor } from "@/lib/model-repo";
import { finalPath, getJob, getShortVideo, listShortVideos } from "@/lib/shorts-repo";
import { trialProject } from "@/lib/trial";
import { arkPublicInfo } from "@/lib/ark";
import { hfPublicInfo } from "@/lib/higgsfield";
import { getFalKey } from "@/lib/fal";
import { runningOf } from "@/lib/shorts-runs";
import "./novice.css";

export const dynamic = "force-dynamic";
const titles = ["选产品", "三维摆位和运镜", "看成片下载"];

export default async function MakePage({ searchParams }: { searchParams: Promise<{ product?: string; video?: string; step?: string; shot?: string }> }) {
  const query = await searchParams;
  const only = trialProject();
  const projects = listLocalProjects().filter((p) => !only || p.id === only);
  const project = projects.find((p) => p.id === (query.product ?? only));
  const candidate = project && query.video ? getShortVideo(query.video) : null;
  const video = candidate && candidate.projectId === project?.id ? candidate : null;
  const step = noviceStep(query.step, Boolean(video));
  const workbench = project ? `/projects/${project.id}/shorts${video ? `/${video.id}` : ""}` : "/dashboard";
  const exportUrl = video && fs.existsSync(finalPath(video)) ? `/api/shorts/${video.id}?final=1` : null;
  return <main className="nv"><div className="nv-inner">
    <header className="nv-top">
      <Link href={noviceHref()} className="nv-brand"><span className="nv-icon" aria-hidden="true">▣</span> 产品短片</Link>
      <ModeLink expert href={workbench} />
    </header>
    <nav aria-label="制作步骤" className="nv-steps">{titles.map((label, index) => {
      const n = index + 1;
      const here = n === step;
      const content = <><b>{n}</b> {label}</>;
      const href = n === 1 ? noviceHref(project?.id) : video ? noviceHref(project?.id, video.id, n as 2 | 3, query.shot) : null;
      return <div key={n} className="contents">
        {n > 1 ? <span aria-hidden="true" className="nv-rule" /> : null}
        {href ? <Link className="nv-step" aria-current={here ? "step" : undefined} href={href}>{content}</Link> :
          <span className="nv-step" aria-disabled>{content}</span>}
      </div>;
    })}</nav>
    {step === 2 && project && video ? <ShortSetPage novice params={Promise.resolve({ id: project.id, videoId: video.id })} searchParams={Promise.resolve({ shot: query.shot })} /> : null}
    {step === 3 && project && video ? <NoviceResults key={video.id} video={video} initialShot={query.shot} finalUrl={exportUrl}
      arkReady={arkPublicInfo().configured} hfReady={hfPublicInfo().configured} falReady={Boolean(getFalKey())} running={runningOf(video.id, (id) => getJob(id)?.status === "completed")} /> : null}
    {step === 1 ? <ProductPicker limited={Boolean(only)} product={project?.id}
      products={projects.map((p) => {
        const photo = listAssets(p.id).find((a) => a.kind === "product_photo" || a.kind === "white_photo");
        return { id: p.id, name: p.name, photo: photo ? `/api/assets/${photo.id}` : undefined, model: !!modelFor(p.id) };
      })}
      videos={project ? listShortVideos(project.id).map((v) => ({ id: v.id, title: v.title, editable: v.shots.length > 0, finished: fs.existsSync(finalPath(v)) || v.shots.some((s) => s.videoJobId) })) : []}
    /> : null}
    <footer className="nv-foot">摆位、预览三维动画和下载已有成片不收费。生成前会先显示费用。</footer>
  </div></main>;
}
