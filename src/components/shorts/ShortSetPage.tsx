import { getBrainKey } from "@/lib/brain/kimi";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { SetShot } from "@/components/production/Set3D";
import { ShortSet, type StageProps } from "@/components/shorts/ShortSet";
import { Card } from "@/components/ui";
import { getProductModel, modelFor } from "@/lib/model-repo";
import { getRig } from "@/lib/product-rig-repo";
import { findLocalProject, getProduct } from "@/lib/repo";
import { getShortVideo, listJobs, listShortVideos } from "@/lib/shorts-repo";
import { STAGE_LABELS, videoTheme } from "@/lib/shorts";
import { autoLayout, BACK_CAM, lowerProductFrame } from "@/lib/shorts-set";
import { autoStage, normLayout } from "@/lib/auto-stage";
import { KB002_RIG } from "@/lib/figures";
import { castLayout, fillActions, seatsOf } from "@/lib/auto-cast";
import { basisOf, shotChecks } from "@/lib/shorts-sync";
import { activeItems, findTheme, type SceneItem } from "@/lib/shorts-scenes";
import { ensureScenes, legacyShotScene, versionOf } from "@/lib/shorts-scenes-repo";
import type { ShotBinding } from "@/components/shorts/SceneEditor";
import { JobPill } from "@/components/shorts/JobPill";
import { castOf } from "@/lib/families-repo";
import { memberKind, roleOf, filmerId, nameRoles } from "@/lib/families";
import { parseOp } from "@/lib/shorts-operator";
import { cameraExportRevision, currentCameraExport } from "@/lib/camera-greybox";
import { rebaseCameraPath } from "@/lib/camera-path";
import { NoviceStage } from "@/components/novice/NoviceStage";
import { NOVICE_AUTO_STAGE, noviceStageItems } from "@/lib/novice-stage";
import { noviceStageConfig, stageNoviceShot } from "@/lib/novice-stage-repo";
import { noviceBeat } from "@/lib/novice-draft";
import { noviceHandAdjusted, noviceMissingContact, noviceNeedsNaturalHold } from "@/lib/novice-contact";

export interface ShortSetPageProps {
  params: Promise<{ id: string; videoId: string }>;
  searchParams: Promise<{ shot?: string; capture?: string; mode?: string; fig?: string; next?: string; run?: string; camera?: string }>;
}

export default async function ShortSetPage({ params, searchParams, novice }: ShortSetPageProps & { novice?: boolean }) {
  const { id, videoId } = await params;
  const sp = await searchParams;
  const v = getShortVideo(videoId);
  if (!findLocalProject(id) || !v || v.projectId !== id) notFound();
  // 画面里用本视频选的颜色款；接触点跟形状走，存在白模 / 原模型上
  const base = getProductModel(id);
  const model = modelFor(id, v.colorId);
  const jobs = listJobs(videoId);
  // 开头标清楚是第几段：切镜后的第二段只拍产品，别让人以为 3D 没摆好
  const labelOf = (s: (typeof v.shots)[number], i: number) => (s.hook ? `#${i + 1} ${s.hook.partOf ? "开头·切镜后" : "开头"}` : `#${i + 1}`);
  const shots: SetShot[] = v.shots.map((s, i) => {
    const frame = jobs.find((j) => j.id === s.frameJobId);
    return {
      needsCapture: !s.compFile,
      locked: s.stage !== "draft" ? "构图已确认：要改机位先在工作台点“退回构图”" : undefined,
      accepted: s.stage === "accepted",
      code: s.id,
      seconds: s.useSeconds,
      selfie: s.hook?.selfie,
      firstFrameUrl: frame?.outputFile ? `/api/shorts/${frame.id}` : undefined,
      cameraExport: s.layout && s.compFile ? { url: `/api/shorts/${v.id}/camera-path?shot=${encodeURIComponent(s.id)}`, revision: cameraExportRevision(v, s), ready: Boolean(currentCameraExport(v, s)) } : undefined,
      label: labelOf(s, i),
      title: `${labelOf(s, i)} ${s.beat} · ${s.camera || "机位未写"} — ${s.description}`,
      original: autoLayout(s, i),
      edited: s.layout,
      refs: [
        ...(s.compFile ? [{ label: "已保存的 3D 构图", fileId: "", video: false, url: `/api/shorts/${v.id}?comp=${s.id}&t=${encodeURIComponent(s.compFile)}` }] : []),
        ...(frame ? [{ label: "首帧", fileId: "", video: false, url: `/api/shorts/${frame.id}` }] : []),
      ],
    };
  });
  // 车里自拍的第一段不用 3D：不放进 3D 页
  const carIds = new Set(v.shots.filter((s) => s.hook?.scene === "car").map((s) => s.id));
  const scenes = ensureScenes(id, listShortVideos(id));
  const sceneItems: Record<string, SceneItem[]> = {};
  const stage: Record<string, StageProps> = {};
  const brainReady = Boolean(getBrainKey());
  const outdoorOf: Record<string, boolean> = {};
  const bindings: ShotBinding[] = v.shots.map((s, i) => {
    const fam = castOf(v.families, s.family ?? 1)?.members ?? [];
    const sh = s.scene ?? legacyShotScene(scenes, v.room, videoTheme(v).theme);
    const sc = scenes.find((x) => x.id === sh.id) ?? scenes[0];
    outdoorOf[s.id] = sc.outdoor;
    const ver = versionOf(sc, sh.v);
    sceneItems[s.id] = novice ? noviceStageItems(ver.items, sh.theme, s.description) : activeItems(ver.items, sh.theme);
    stage[s.id] = {
      locked: s.stage !== "draft" ? "构图已确认：要改人偶和产品位置，先回镜头点“退回构图”" : undefined,
      accepted: s.stage === "accepted",
      layout: s.layout ?? autoLayout(s, i),
      scene: { id: sc.id, name: sc.name, v: ver.v, theme: sh.theme, themeLabel: findTheme(sh.theme).label },
      items: ver.items,
      brainReady,
      productLen: base?.lengthCm ? base.lengthCm / 100 : 0.8,
      productWidth: base?.cad?.ok && base.cad.widthCm ? base.cad.widthCm / 100 : undefined,
      productHeight: base?.cad?.ok && base.cad.heightCm ? base.cad.heightCm / 100 : undefined,
      noProduct: /^\s*(无产品|没有产品|不出现产品)/.test(s.productNote ?? ""),
      fresh: !s.layout?.figures?.length,
      closeUp: /特写|近景|close/i.test(s.camera ?? ""),
      backCam: BACK_CAM.test(s.camera ?? ""),
      sceneWarn: shotChecks({ ...s, layout: s.layout ?? autoLayout(s, i) }, basisOf(s, { name: sc.name, outdoor: sc.outdoor, sh, theme: videoTheme(v).theme === "custom" ? `custom:${videoTheme(v).themeText ?? ""}` : videoTheme(v).theme })).find((x) => x.startsWith("场地是")),
      members: fam.filter((m) => !!s.hook?.selfie || m.id !== filmerId(v, s, fam)).map((m) => ({ id: m.id, name: m.name, kind: memberKind(m), h: m.heightCm / 100, role: m.role, label: `${m.name}（${roleOf(m.role).label}，${(m.heightCm / 100).toFixed(2)} 米）` })),
    };
    const others = fam.filter((m) => !(stage[s.id].members ?? []).some((x) => x.id === m.id));
    // 没摆过、或摆过但一个人都没有（分镜写了人）：按分镜文字摆人
    if ((!novice || s.noviceCast === undefined) && !s.layout?.figures?.length) {
      const c = castLayout(stage[s.id].layout, nameRoles(`${s.camera} ${s.description}`, fam), stage[s.id].members ?? [], stage[s.id].productLen, seatsOf(sceneItems[s.id]), others);
      stage[s.id].layout = c;
    }
    // 人偶「动作」栏空着就按分镜填好（没确认构图的镜头）
    if (s.stage === "draft") stage[s.id].layout = fillActions(stage[s.id].layout, s.description, stage[s.id].members ?? [], others);
    // 没保存过的镜头：平台按固定顺序一次摆好（人 → 机位 → 拍头 → 挪道具），3D 页打开时直接用，不再各自改
    if ((!novice || s.hook?.selfie) && !s.layout && s.stage === "draft" && !carIds.has(s.id)) {
      const a = autoStage(stage[s.id].layout, { rig: (base ? getRig(base.id) : null) ?? KB002_RIG, items: sceneItems[s.id], members: stage[s.id].members ?? [], len: stage[s.id].productLen ?? 0.8, width: stage[s.id].productWidth, height: stage[s.id].productHeight, close: Boolean(stage[s.id].closeUp), backCam: Boolean(stage[s.id].backCam), noProduct: Boolean(stage[s.id].noProduct) });
      stage[s.id].layout = a.layout;
      stage[s.id].auto = { moves: a.moves, note: a.notes.join("；") };
    }
    // 3D 地图截构图用的是 shots 里的布局：和编辑器用同一份（按分镜摆好的人），不然自动截出来的构图里没有人
    const cast = stage[s.id].layout;
    if (!s.layout) shots[i].original = cast;
    else if (!s.layout.figures?.length && cast.figures?.length) {
      shots[i].edited = { ...s.layout, figures: cast.figures, figure: true, source: cast.source };
      shots[i].needsCapture = true;
    }
    if (!novice && s.layout && s.stage === "draft" && !carIds.has(s.id) && !stage[s.id].noProduct) {
      const layout = stage[s.id].layout;
      const before = JSON.stringify([
        layout.figures ?? [],
        layout.bike,
        layout.bikeYaw ?? 0,
        layout.bikeLift ?? 0,
        layout.bikePitch ?? 0,
        layout.bikeRoll ?? 0,
        layout.bikeGround ?? 0,
      ]);
      const result = normLayout(layout, { rig: (base ? getRig(base.id) : null) ?? KB002_RIG, items: sceneItems[s.id], members: stage[s.id].members ?? [], len: stage[s.id].productLen ?? 0.8 });
      const after = JSON.stringify([
        result.layout.figures ?? [],
        result.layout.bike,
        result.layout.bikeYaw ?? 0,
        result.layout.bikeLift ?? 0,
        result.layout.bikePitch ?? 0,
        result.layout.bikeRoll ?? 0,
        result.layout.bikeGround ?? 0,
      ]);
      if (before !== after) {
        stage[s.id].layout = result.layout;
        stage[s.id].auto = { moves: [], note: result.notes.join("；") };
        shots[i].edited = result.layout;
        shots[i].needsCapture = true;
      }
    }
    if (!novice && s.layout && !s.compFile && s.stage === "draft" && !carIds.has(s.id) && !stage[s.id].noProduct && !stage[s.id].closeUp) {
      const layout = stage[s.id].layout;
      const framed = rebaseCameraPath(lowerProductFrame(layout, stage[s.id].productLen, stage[s.id].productHeight ?? (base ? getRig(base.id)?.gripY : undefined), stage[s.id].productWidth), layout, Boolean(s.hook?.selfie));
      stage[s.id].layout = framed;
      shots[i].edited = framed;
    }
    return { code: s.id, label: labelOf(s, i), scene: sh, family: s.family ?? 1, special: s.special ?? "", locked: shots[i].locked };
  });
  const filmers = Object.fromEntries(
    v.shots.map((s) => {
      const ms = castOf(v.families, s.family ?? 1)?.members ?? [];
      const id = filmerId(v, s, ms);
      return [s.id, { value: s.filmer ?? "", video: v.filmer ?? "", h: ms.find((m) => m.id === id)?.heightCm, dflt: v.filmer ? (ms.find((m) => m.id === v.filmer)?.name ?? "不指定") : `自动：${ms.find((m) => m.id === filmerId(v, { ...s, filmer: undefined }, ms))?.name ?? "画面外的人"}`, options: ms.map((m) => ({ id: m.id, label: `${m.name}（${roleOf(m.role).label}，${(m.heightCm / 100).toFixed(2)} 米）` })) }];
    }),
  );
  if (novice) {
    const config = noviceStageConfig(v);
    const contactFailed = new Set(v.shots.filter(({ layout }) =>
      config.rideKind !== "other" && layout && noviceMissingContact(layout, config.rig)).map((s) => s.id));
    const postureFailed = new Set(v.shots.filter(({ layout }) =>
      config.rideKind !== "other" && layout && !noviceHandAdjusted(layout) && noviceNeedsNaturalHold(layout, config.rig)).map((s) => s.id));
    const eligible = shots.filter((s) => !carIds.has(s.code));
    const selected = shots.find((s) => s.code === sp.shot) ?? eligible.find((s) => !s.locked && s.needsCapture)
      ?? eligible.find((s) => !s.locked) ?? eligible[0] ?? shots[0];
    if (!selected) return <p className="nv-card">还没有分镜，请在专家工作台补好分镜再回来。</p>;
    const index = shots.indexOf(selected);
    const story = v.shots[index];
    const auto = stageNoviceShot(v, story, index, scenes, config);
    const saved = selected.edited;
    const failed = contactFailed.has(story.id);
    const handAdjusted = noviceHandAdjusted(story.layout);
    const autoRepair = story.stage === "draft" && (failed || postureFailed.has(story.id)) && !handAdjusted && auto !== null && !noviceMissingContact(auto, config.rig);
    const stage = autoRepair || story.stage === "draft" && auto && !story.compFile && (!saved || saved.source === NOVICE_AUTO_STAGE) ? auto : saved;
    const people = (castOf(v.families, story.family ?? 1)?.members ?? []).map(({ id, name }) => ({ id, name }));
    const items = v.studioProductOnly ? {} : sceneItems;
    const keepGround = !v.studioProductOnly || Boolean((selected.edited ?? auto)?.figures?.length);
    return <NoviceStage key={selected.code} projectId={id} videoId={videoId} selected={selected.code}
      shot={carIds.has(selected.code) ? undefined : { ...selected, edited: stage, needsCapture: selected.needsCapture || failed || autoRepair, original: auto ?? selected.original, noviceAuto: auto ?? undefined,
        ...(failed || autoRepair ? { refs: selected.refs?.filter((ref) => ref.label !== "已保存的 3D 构图"), cameraExport: undefined } : {}) }}
      legacyContact={failed ? autoRepair ? "auto" : "manual" : autoRepair ? "posture" : undefined}
      story={story} people={people}
      shots={v.shots.map((s, i) => ({ code: s.id, label: `第 ${i + 1} 镜 · ${noviceBeat(s.beat)}`,
        status: carIds.has(s.id) ? "不用摆位" : s.stage !== "draft" ? STAGE_LABELS[s.stage] :
          contactFailed.has(s.id) ? noviceHandAdjusted(s.layout) ? "待修正" : "待重新保存" :
          postureFailed.has(s.id) ? "待重新保存" :
          !shots[i].needsCapture ? "已保存" : !s.layout || s.layout.source === NOVICE_AUTO_STAGE ? NOVICE_AUTO_STAGE : "待保存" }))}
      sceneItems={items} noviceKeepGround={keepGround}
      glbUrl={model ? `/api/models/${model.id}` : null}
      productSize={config.size} productLengthCm={base?.lengthCm} rideKind={config.rideKind}
      productLen={config.length} productWidth={config.width} productHeight={config.height}
      rig={config.rig} />;
  }
  return (
    <>
      <JobPill videoId={videoId} projectId={id} />
      {!model ? (
        <Card title="还没有产品 3D 模型">
          <p className="text-sm text-neutral-300">
            先到{" "}
            <Link href={`/projects/${id}/product`} className="text-amber-300 underline">
              产品页
            </Link>{" "}
            上传带材质的 GLB 模型；没有模型时地图里只用白色方块代替产品。
          </p>
        </Card>
      ) : null}
      {carIds.size && (!sp.shot || [...carIds].some((x) => x.startsWith(sp.shot!))) ? (
        <Card title="车里自拍">
          <p className="text-sm text-neutral-300">
            {v.shots.flatMap((s, i) => (carIds.has(s.id) ? [`#${i + 1}`] : [])).join("、")} 开头在车里自拍，不用 3D，三轮车不入镜，所以这里没有这一段。切镜后的第二段照案例只拍产品，没有人。
          </p>
        </Card>
      ) : null}
      {shots.length === 0 ? (
        <Card title="还没有分镜">
          <p className="text-sm text-neutral-300">先在工作台选创意、出分镜。</p>
        </Card>
      ) : (
        <ShortSet
          key={`${sp.shot ?? ""}:${sp.capture ?? ""}`}
          stage={stage}
          initialSel={sp.fig}
          initialCamera={sp.camera === "1"}
          projectId={id}
          videoId={videoId}
          shots={shots.filter((x) => !carIds.has(x.code))}
          bindings={bindings.filter((x) => !carIds.has(x.code))}
          operators={Object.fromEntries(v.shots.map((s) => [s.id, outdoorOf[s.id] && parseOp(s.operator).pose === "sit" ? "crouch" : (s.operator ?? "")]))}
          filmers={filmers}
          scenes={scenes}
          sceneItems={sceneItems}
          glbUrl={model ? `/api/models/${model.id}` : null}
          productSize={getProduct(id)?.bible.find((field) => field.key === "size")?.value ?? ""}
          productLengthCm={base?.lengthCm}
          modelId={base?.id ?? null}
          rig={base ? getRig(base.id) : null}
          initialCode={sp.shot ?? v.shots.find((s) => s.stage !== "accepted")?.id ?? ""}
          autoCapture={sp.capture === "1"}
          backgroundCapture={sp.capture === "1" && Boolean(sp.run)}
          nextCode={sp.capture === "1" && v.shots.some((s) => s.id === sp.next) ? sp.next : undefined}
          title={v.title}
        />
      )}
    </>
  );
}
