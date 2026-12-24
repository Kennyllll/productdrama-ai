import fs from "node:fs";
import path from "node:path";
import Link from "next/link";
import { ModeLink } from "@/components/novice/ModeLink";
import { ProductPicker } from "@/components/novice/ProductPicker";
import { ExistingShorts, type ShortCard } from "@/components/novice/ExistingShorts";
import { NoviceResults } from "@/components/novice/NoviceResults";
import { NoviceCreate } from "@/components/novice/NoviceCreate";
import ShortSetPage from "@/components/shorts/ShortSetPage";
import { noviceHref, noviceStep } from "@/lib/novice-flow";
import { productPhoto } from "@/lib/novice-photos";
import { novicePhotoLibrary } from "@/lib/novice-photo-library";
import { listLocalProjects, listAssets } from "@/lib/repo";
import { listColors, modelFor } from "@/lib/model-repo";
import { finalPath, getJob, getShortVideo, isUserShortVideo, jobFilePath, listNoviceShortVideos, listShortVideos, videoDir } from "@/lib/shorts-repo";
import { trialProject } from "@/lib/trial";
import { arkPublicInfo } from "@/lib/ark";
import { hfPublicInfo } from "@/lib/higgsfield";
import { getFalKey } from "@/lib/fal";
import { runningOf } from "@/lib/shorts-runs";
import { ensureScenes } from "@/lib/shorts-scenes-repo";
import { listTemplates } from "@/lib/shorts-templates-repo";
import { SHORT_TEMPLATES, shortTemplateDisplay } from "@/lib/shorts";
import { noviceBeat } from "@/lib/novice-draft";
import { productGapsOf } from "@/lib/product-readiness-repo";
import "./novice.css";

export const dynamic = "force-dynamic";
const titles = ["选产品", "三维摆位和运镜", "看成片下载"];

export default async function MakePage({ searchParams }: { searchParams: Promise<{ product?: string; video?: string; step?: string; shot?: string; new?: string; shorts?: string }> }) {
  const query = await searchParams;
  const only = trialProject();
  const projects = listLocalProjects().filter((p) => !only || p.id === only);
  const project = projects.find((p) => p.id === (query.product ?? only));
  const candidate = project && query.video && isUserShortVideo(project.id, query.video) ? getShortVideo(query.video) : null;
  const video = candidate && candidate.projectId === project?.id ? candidate : null;
  const step = noviceStep(query.step, Boolean(video));
  const offerSetup = step === 1 && query.new === "1" && project;
  const setupAssets = offerSetup ? listAssets(offerSetup.id) : [];
  const projectVideos = offerSetup ? listShortVideos(offerSetup.id) : [];
  const photos = offerSetup ? novicePhotoLibrary(ensureScenes(offerSetup.id, projectVideos),
    [...projectVideos, ...projects.filter((p) => p.id !== offerSetup.id).flatMap((p) => listShortVideos(p.id))]) : null;
  const workbench = project ? `/projects/${project.id}/shorts${video ? `/${video.id}${step === 2 ? `/set${query.shot ? `?shot=${encodeURIComponent(query.shot)}` : ""}` : ""}` : ""}` : "/dashboard";
  const exportUrl = video && fs.existsSync(finalPath(video)) ? `/api/shorts/${video.id}?final=1` : null;
  const products = step === 1 && !offerSetup ? projects.map((p) => ({
    id: p.id, name: p.name, photo: productPhoto(listAssets(p.id)), model: !!modelFor(p.id),
  })) : [];
  const canCreateShort = products.some((p) => p.id === project?.id && (p.photo || p.model));
  const cards: ShortCard[] = products.filter((p) => !project || p.id === project.id).flatMap((p) =>
    listNoviceShortVideos(p.id).map(({ video: v, exported, archived }): ShortCard => {
      const frame = v.shots.find((s) => {
        const j = s.frameJobId && getJob(s.frameJobId);
        const file = j && jobFilePath(j);
        return j && j.kind === "frame" && j.videoId === v.id && j.status === "completed" && file && fs.existsSync(file);
      });
      const comp = !frame && v.shots.find((s) => s.compFile && /^comp-[a-z0-9-]+\.png$/.test(s.compFile)
        && fs.existsSync(path.join(videoDir(v.projectId, v.id), s.compFile)));
      const thumb = frame ? `/api/shorts/${frame.frameJobId}` : comp ? `/api/shorts/${v.id}?comp=${encodeURIComponent(comp.id)}` : p.photo;
      return { id: v.id, project: p.id, product: p.name, title: v.title.trim() || "未命名短片", updatedAt: v.updatedAt, thumb,
        status: exported ? "已完成" : v.shots.some((s) => s.videoJobId) ? "有镜头成片" : v.shots.length ? "制作中" : "草稿",
        archived, hasShots: v.shots.length > 0 };
    })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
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
    {offerSetup && photos ? <NoviceCreate key={offerSetup.id} product={{ id: offerSetup.id, name: offerSetup.name }}
      styles={[...SHORT_TEMPLATES.map((t) => ({ id: t.id, label: shortTemplateDisplay(t).label, shots: t.beats.map((b) => ({ beat: noviceBeat(b.label), description: b.hint, useSeconds: b.seconds, caption: "" })) })),
        ...listTemplates().map((t) => ({ id: `tpl:${t.id}`, label: `${t.name}（我的模板）`, theme: t.theme, themeText: t.themeText,
          resolution: t.resolution, shots: t.shots.map(({ beat, description, useSeconds, caption }) => ({ beat: noviceBeat(beat), description, useSeconds, caption })) }))]}
      families={photos.families}
      scenes={photos.scenes}
      colors={[{ id: "", name: "产品原色" }, ...listColors(offerSetup.id)].map((c) => ({
        id: c.id, label: c.name, photos: [{ id: c.id, label: c.name, src: productPhoto(setupAssets, c.id || null) }],
      }))}
      readiness={productGapsOf(offerSetup.id)} /> : null}
    {step === 1 && !offerSetup ? <div className="nv-home">
      <ProductPicker limited={Boolean(only)} product={project?.id} products={products} />
      <ExistingShorts selectedProduct={project?.id} newShortHref={canCreateShort ? `${noviceHref(project?.id)}&new=1` : undefined} cards={cards} filter={query.shorts} />
    </div> : null}
    <footer className="nv-foot">摆位、预览三维动画和下载已有成片不收费。生成前会先显示费用。</footer>
  </div></main>;
}
