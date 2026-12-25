"use server";
import { createHash } from "node:crypto";

import fs from "node:fs";
import { logoLock, shotClipPath } from "@/lib/logo-lock";
import { productPhotos } from "@/lib/product-photos";
import { requireProductReady } from "@/lib/product-readiness-repo";
import { getAdFacts } from "@/lib/ad-facts-repo";
import { exportReport, formalExportError } from "@/lib/export-check";
import { getBrainKey as brainKey, kimiChat, parseJson } from "@/lib/brain/kimi";
import { dropIgnored, parseStoryIssues, STORY_FIELDS, storyBlock, storyBlockIssues, storyHash, storyKey, storyLabel, storyNeedsAutoFix, storyRewrites, storyStale, unifyScenePlan } from "@/lib/story-check";
import { previewPath } from "@/lib/export-paths";
import { keyFromPath, putFile, readFile, storageKey } from "@/lib/storage";
import { randomUUID } from "node:crypto";
import { approvedPriceMatches, STORY_CHECK_USD, visualCheckUsd } from "@/lib/short-check-cost";
import { revalidatePath } from "next/cache";
import { AiError, chatJson } from "@/lib/ai/client";
import { reviewShortFrame, reviewShortVideo, checkMoveDirection, locateHandlebar, visionReady, withVisionSpend, realismRefJob } from "@/lib/vision-qa";
import { dropBarClaims, gripsHeld, handIssue, handlebarIssue, jointAlong } from "@/lib/handlebar-measure";
import { barMaskPng, barPatchPlan, barPatchPrompt, pasteBarPatch, type MaskRect, type PatchBox } from "@/lib/bar-patch";
import ffmpegPath from "ffmpeg-static";
import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHook, getHook } from "@/lib/hooks-repo";
import { cleanHookValues, fillCaption, HOOK_ENTRIES } from "@/lib/hooks";
import { isHookEffect } from "@/lib/hook-effects";
import { bodyOf, budgetOf, compSavedAt, hookParts, hooksOf, isExtraHook, needsComposite, shotSound, type CheckSpend, type StoryFix, type StoryIssueKind } from "@/lib/shorts";
import { afterLogoLock, trimAdvice } from "@/lib/video-trim";
import { applySelfie, buildHookLayout, cleanHookPeople, DEFAULT_STAGE, peopleText, renameText, VIEW_LABEL, type HookPerson, addNamedPeople } from "@/lib/hook-stage";
import { shortConceptPrompt, shortShotsPrompt } from "@/lib/ai/short-prompts";
import { FILMER_VOICE_RULE, hasFilmerVoice, rewriteFilmerVoice } from "@/lib/filmer-voice";
import { hasChineseSpeech, hasHan, migrateSpokenQuotes, shotHasChineseSpeech, SPEECH_BLOCK, SPOKEN_LANGUAGE_RULE } from "@/lib/short-speech";
import { allowedPropPrompt, isUnscriptedPropIssue } from "@/lib/short-props";
import { PRODUCT_FRAMING_RULE, PRODUCT_LOGO_RULE, PRODUCT_MOTION_RULE, productGroundBlock, productPresentation } from "@/lib/shorts-set";
import { noviceProductDimensions } from "@/lib/novice-framing";
import { deleteRequest, estimate, getStatus, HiggsfieldError, submit, uploadFile, type HfRequest } from "@/lib/higgsfield";
import { uploadToFal as uploadToFalHost } from "@/lib/fal";
import { falGetImage, falSubmitImage, isFalModel } from "@/lib/fal-image";
import { arkFindTask, arkGetTask, arkSubmitVideo, arkUsd, isArkModel, type ArkVideoInput } from "@/lib/ark";
import { assetPath, findLocalProject, getProduct, listAssets } from "@/lib/repo";
import {
  findTemplate,
  shortTemplateDisplay,
  FRAME_MODEL,
  FRAME_USD_FALLBACK,
  jobModelOf,
  frameModelOf,
  SHORT_FRAME_MODELS,
  BAR_PATCH_MODEL,
  BAR_PATCH_USD,
  paramsKey,
  quoteJob,
  VIDEO_MIN_SEC,
  VIDEO_MAX_SEC,
  shotHasPeople,
  videoUsdPerSec,
  VIDEO_USD_PER_SEC,
  type GenJob,
  type JobKind,
  type Quote,
  type ShortConcept,
  type ShortShot,
  type ShortVideo,
  type VideoResolution,
  operatorPrompt,
  videoTheme,
  waitingFor,
  type ShotHook,
} from "@/lib/shorts";
import { endCardStill, lastFrame, renderShort } from "@/lib/shorts-render";
import { MUSIC_MODEL, musicPrompt, musicSeconds, musicUsd } from "@/lib/short-music";
import { composeMusic, speak } from "@/lib/elevenlabs";
import { ctaKeyword, maxWords, VOICE_MODEL, voiceLabel, VOICES, voiceSlots, voiceUsd } from "@/lib/short-voice";
import { cleanLayout, dropCameraMoves, guessRoom, keepPrevFrame, layoutText, mirrorAngle, sceneLayoutTxt, sceneRefText, missingSidePhoto, moveText, nearestPhoto, photoAngle, photoFacingNote, photoUsable, extraPhotoOk, PRODUCT_REF_VIEWS, productView, rideDirText, T_BAR_RE, handlebarSource, handlebarRefText, camKind } from "@/lib/shorts-set";
import { activeItems, findTheme, occasionRule, scenePropAllowList, sceneRefVersion, sceneText } from "@/lib/shorts-scenes";
import { cleanCanvas, orderFromChain, seqChains } from "@/lib/shorts-canvas";
import { createScene, ensureScenes, getScene, legacyShotScene, saveScene, themedScene, versionOf } from "@/lib/shorts-scenes-repo";
import { createTemplate, deleteTemplate, getTemplate, saveTemplate, type TemplateScene, type TemplateShot } from "@/lib/shorts-templates-repo";
import type { Scene, SceneItem } from "@/lib/shorts-scenes";
import { cadDir, getColor, getProductModel, modelFor, modelPath, modelPrecision } from "@/lib/model-repo";
import { addRule, type SetLayout, type SetMove } from "@/lib/production-repo";
import { cameraPathMotion, cameraPose, cameraPreset, cameraStart, rebaseCameraPath, scaleCameraPose } from "@/lib/camera-path";
import { currentCameraExport } from "@/lib/camera-greybox";
import { noviceStageConfig, stageNoviceShot } from "@/lib/novice-stage-repo";
import { noviceCameraOf, noviceCameraText } from "@/lib/novice-draft";
import { NOVICE_AUTO_STAGE, noviceStageItems } from "@/lib/novice-stage";
import { noviceStagePose } from "@/lib/novice-contact";
import { holdHasContact } from "@/lib/novice-holds";
import { stageSamples } from "@/lib/stage-consistency";
import { REFERENCE_VIDEO_MODEL, REFERENCE_VIDEO_RESOLUTION, referenceVideoInput, referenceVideoPrice } from "@/lib/reference-video";
import { figuresOf, KB002_RIG, RIDE_KINDS, rideKindOf } from "@/lib/figures";
import { gripCount, gripsBoth, unsupportedBalanceBike, wantsGrip } from "@/lib/stage-rules";
import { basisOf, shotChecks, shotSync, TEXT_FIELDS, THEME_WORDS, type ShotSync, type TextField } from "@/lib/shorts-sync";
import { cleanCarDraft, cleanShotNotes, dropGlare, dropSlow, frameLimit, refLines } from "@/lib/prompt-clean";
import { captionIssues, castConflicts, fullSync, placeOf, rigOf, syncOf } from "@/lib/shorts-sync-state";
import { defaultOperator, DIRECT_ADDRESS_RULE, isFilmerHandIssue, normalizeOperator, OFF_CAMERA_RULE, OP_POSES, parseOp, poseOf, withoutFilmerGestures } from "@/lib/shorts-operator";
import { blockingText, handContacts, handlebarOnScreen, itemSight, PEDAL_RULE } from "@/lib/shorts-blocking";
import path from "node:path";
import sharp from "sharp";
import {
  addLedgerEntry,
  createShortVideo,
  deleteShortVideo,
  getJob,
  getShortVideo,
  hookFinalPath,
  finalPath,
  insertJob,
  jobFilePath,
  listJobs,
  listShortVideos,
  saveJobOutput,
  saveShortVideo,
  toJobView,
  videoDir,
  updateJob,
  type JobRecord,
  shortCheckSpend,
} from "@/lib/shorts-repo";
import { reservedOf, runKey, runningOf, runs, withVideoLock, type RunInfo } from "@/lib/shorts-runs";
import { currentActor, requireAdmin } from "@/lib/admin";
import { logAction } from "@/lib/audit-repo";
import { applyBudgetChange } from "@/lib/budget-change";
import { missingBody, shortSpend } from "@/lib/spend";
import { auditJobEnd, auditStage, auditSubmit, gateOverLimit, recordExport, trashCleared, trashReplaced, trashShortVideo, trashShots } from "@/lib/short-audit";
import { getRig } from "@/lib/product-rig-repo";
import { castOf, getFamily, portraitPath } from "@/lib/families-repo";
import { familyWord, leftovers, mapCast, swapText, type Swap, type TemplateCastMember } from "@/lib/template-retarget";
import { memberKind, memberText, filmerId, nameRoles, portraitFor, type FamilyMember } from "@/lib/families";
import { bindFigures, fillActions } from "@/lib/auto-cast";
import { fitFigureActions, promptConflicts } from "@/lib/shorts-conflicts";
import { assertTrialBudget, trialBlock } from "@/lib/trial";
import { getHfCreds } from "@/lib/higgsfield";
import { listExportVersions } from "@/lib/export-versions-repo";
import { estimateAutopilot, nextAutoStep, type AutopilotEstimate } from "@/lib/autopilot";

type Result<T> = { error?: string; result?: T };
const fail = (e: unknown) => ({ error: e instanceof HiggsfieldError || e instanceof AiError || e instanceof Error ? e.message : "操作失败" });

export interface StudioState {
  /** 后台生成中（含失败原因，用户点“知道了”才清掉） */
  running: Record<string, RunInfo>;
  video: ShortVideo;
  jobs: GenJob[];
  checkSpend: CheckSpend;
  /** 每镜文字和 3D 的同步检查 */
  sync: Record<string, ShotSync>;
}

const state = (videoId: string): StudioState => {
  const video = getShortVideo(videoId)!;
  return { video, jobs: listJobs(videoId).map(toJobView), checkSpend: shortCheckSpend(video), sync: syncOf(video), running: runningOf(videoId, (id) => getJob(id)?.status === "completed") };
};

function load(videoId: string): ShortVideo {
  const v = getShortVideo(videoId);
  if (!v || !findLocalProject(v.projectId)) throw new Error("短视频不存在");
  return v;
}

// 后台跑的任务（剧本对账、出图）在请求结束后也会调到这里，Next 不让那时刷新缓存：刷不了就算了，页面自己会轮询
const refresh = (v: { projectId: string; id: string }) => {
  try {
    revalidatePath(`/projects/${v.projectId}/shorts/${v.id}`);
  } catch {}
};

/** checks=true：给自动检查用，只发已确认的资料（没确认的可能写错，照着查会误报） */
function productText(projectId: string, checks = false): string {
  const p = getProduct(projectId);
  if (!p) return "（产品资料为空）";
  return [
    `名称：${p.name || "未填写"}；品类：${p.category || "未填写"}`,
    p.sellingPoints.length ? `卖点：${p.sellingPoints.join("；")}` : "",
    ...p.bible.filter((f) => f.value.trim() && !(checks && f.needsConfirmation)).map((f) => `${f.label}：${f.value}`),
  ]
    .filter(Boolean)
    .join("\n");
}

/** 产品资料里没写有推杆：大人推车时生图 / 视频会照「常见三轮车」加一根推杆，得写明没有 */
const noPushBar = (projectId: string) => !/推杆|推把|push (handle|bar)|parent handle/i.test(productText(projectId));
const NO_PUSH_BAR = "No push handle or push bar on the product.";

const hasPackaging = (projectId: string) => listAssets(projectId).some((a) => a.kind === "packaging_photo");
function requirePackaging(projectId: string, templateId: string) {
  if (findTemplate(templateId).needsPackaging && !hasPackaging(projectId)) throw new Error("开箱视频要先在产品页上传真实包装照片，包装不让 AI 编");
}

/** 家庭位 → 家庭库 id：只留存在的家庭 */
function cleanFams(f: Record<string, string> | undefined): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const [k, id] of Object.entries(f ?? {})) if (/^[1-9]$/.test(k) && typeof id === "string" && getFamily(id)) out[k] = id;
  return Object.keys(out).length ? out : undefined;
}

export async function createShortVideoAction(projectId: string, title: string, templateId: string, theme = "none", themeText = "", families?: Record<string, string>): Promise<Result<string>> {
  try {
    if (!findLocalProject(projectId)) throw new Error("项目不存在");
    requireProductReady(projectId);
    requirePackaging(projectId, templateId);
    const th = findTheme(theme).id;
    const text = th === "custom" ? themeText.trim().slice(0, 300) : "";
    if (th === "custom" && !text) throw new Error("自定义节日要写清楚是什么节日");
    const t = title.trim().slice(0, 60) || `${shortTemplateDisplay(findTemplate(templateId)).label} · ${listShortVideos(projectId).length + 1}`;
    const id = createShortVideo(projectId, t, findTemplate(templateId).id, { theme: th, themeText: text || undefined });
    const fams = cleanFams(families);
    if (fams) {
      const nv = load(id);
      nv.families = fams;
      saveShortVideo(nv);
    }
    revalidatePath(`/projects/${projectId}/shorts`);
    return { result: id };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteShortVideoAction(videoId: string): Promise<Result<true>> {
  try {
    const v = load(videoId);
    if (listJobs(videoId).some((j) => j.status === "submitting" || j.status === "submitted")) throw new Error("还有任务在生成中，等结束再删");
    await trashShortVideo(v);
    deleteShortVideo(videoId);
    revalidatePath(`/projects/${v.projectId}/shorts`);
    return { result: true };
  } catch (e) {
    return fail(e);
  }
}

const clampNum = (n: unknown, lo: number, hi: number, d: number) => (typeof n === "number" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d);
const str = (s: unknown, max: number) => (typeof s === "string" ? s.slice(0, max) : "");

function cleanHook(h: unknown, useSeconds: number): ShotHook {
  const x = (h ?? {}) as Partial<ShotHook>;
  const cut = typeof x.cut === "number" && x.cut >= 0.3 && x.cut <= useSeconds - 0.3 ? Math.round(x.cut * 10) / 10 : undefined;
  const lib =
    typeof x.libId === "string" && x.libId
      ? {
          libId: x.libId.slice(0, 60),
          libName: str(x.libName, 40),
          values: Object.fromEntries(Object.entries(x.values && typeof x.values === "object" ? x.values : {}).filter(([k, val]) => /^\w{1,30}$/.test(k) && typeof val === "string").slice(0, 12).map(([k, val]) => [k, String(val).slice(0, 200)])),
          entry: str(x.entry, 20),
          captionTpl: str(x.captionTpl, 200),
          visualKeys: Array.isArray(x.visualKeys) ? x.visualKeys.filter((k): k is string => typeof k === "string").slice(0, 12) : [],
        }
      : {};
  const fx = {
    ...(isHookEffect(x.effect) ? { effect: x.effect } : {}),
    ...(x.selfie ? { selfie: true, line: str(x.line, 200).trim(), ...(str(x.lineZh, 200).trim() ? { lineZh: str(x.lineZh, 200).trim() } : {}), ...(x.scene === "car" ? { scene: "car" as const } : {}), ...(typeof x.who === "string" && x.who ? { who: x.who.slice(0, 60) } : {}) } : {}),
    ...(typeof x.partOf === "string" && x.partOf ? { partOf: x.partOf.slice(0, 60) } : {}),
  };
  return { name: str(x.name, 30).trim() || "开头", cut, zoomB: cut ? Math.round(clampNum(x.zoomB, 1, 1.5, 1) * 100) / 100 : undefined, ...lib, ...fx };
}


function unifyVideoScenes(v: ShortVideo): string[] {
  const { theme, themeText } = videoTheme(v);
  const fixed: string[] = [];
  for (const move of unifyScenePlan(v.shots)) {
    const s = v.shots.find((x) => x.id === move.shotId);
    const full = getScene(move.sceneId);
    const latestVersion = full?.versions[full.versions.length - 1]?.v;
    if (!s || !full || latestVersion === undefined) continue;
    s.scene = themedScene(full, latestVersion, theme, themeText);
    s.textBasis = basisOf(s, placeOf(v, s));
    fixed.push(`${storyLabel(v, s)} 换成和其他镜头同一个场地「${full.name}」`);
  }
  return fixed;
}

function cleanShot(s: Partial<ShortShot>, prev?: ShortShot): ShortShot {
  const gen0 = Math.round(clampNum(s.genSeconds, VIDEO_MIN_SEC, 12, VIDEO_MIN_SEC));
  const want = Number(s.useSeconds);
  // 还没出视频时「用」的秒数比生成长：把生成秒数一起加长，不悄悄改小用户填的数
  const genSeconds = !prev?.videoJobId && Number.isFinite(want) && want > gen0 ? Math.min(12, Math.ceil(want)) : gen0;
  return {
    id: prev?.id ?? (typeof s.id === "string" && /^[a-z0-9-]{4,40}$/.test(s.id) ? s.id : randomUUID().slice(0, 8)),
    beat: str(s.beat, 40),
    useSeconds: Math.round(clampNum(s.useSeconds, 1, genSeconds, Math.min(3, genSeconds)) * 10) / 10,
    trimStart: Math.round(clampNum(s.trimStart, 0, 11, 0) * 10) / 10,
    ...(Number(s.speed) >= 1 ? { speed: Math.round(clampNum(s.speed, 1, 1.5, 1) * 10) / 10 } : {}),
    genSeconds,
    description: str(s.description, 600),
    noviceCast: prev?.noviceCast,
    novicePrompt: prev?.novicePrompt,
    camera: str(s.camera, 200),
    caption: str(s.caption, 160),
    productNote: str(s.productNote, 300),
    compositeNote: str(s.compositeNote, 300),
    operator: normalizeOperator(s.operator),
    filmer: s.filmer ? str(s.filmer, 80) : undefined,
    framePrompt: str(s.framePrompt, 2000),
    motionPrompt: str(s.motionPrompt, 1000),
    // 关口状态只能由关口动作改变，编辑时沿用服务器上的值
    stage: prev?.stage ?? "draft",
    issues: prev?.issues ?? [],
    frameCheck: prev?.frameCheck,
    videoCheck: prev?.videoCheck,
    logoLock: prev?.logoLock,
    frameModel: prev?.frameModel,
    layout: prev?.layout ?? null,
    compFile: prev?.compFile ?? null,
    cameraGreybox: prev?.cameraGreybox,
    frameJobId: prev?.frameJobId ?? null,
    videoJobId: prev?.videoJobId ?? null,
    endCard: prev?.endCard,
    checkNote: str(s.checkNote, 400),
    textBasis: prev?.textBasis,
    // 场地、家庭、镜头特殊要求由场地地图管理，保存分镜时沿用服务器上的值
    scene: prev?.scene,
    scenePinned: prev?.scenePinned,
    family: prev?.family,
    special: prev?.special,
    hook: s.hook ? cleanHook(s.hook, genSeconds) : s.hook === undefined ? prev?.hook : undefined,
  };
}

const EN_STALE = "en-stale";

export async function saveShortVideoAction(
  videoId: string,
  patch: { title?: string; brief?: string; templateId?: string; resolution?: VideoResolution; sound?: boolean; exportSound?: boolean; musicOn?: boolean; conceptId?: string | null; shots?: Partial<ShortShot>[]; exportHooks?: string[]; captions?: boolean; colorId?: string | null },
): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    if (patch.colorId !== undefined) {
      const c = patch.colorId ? getColor(patch.colorId) : null;
      if (patch.colorId && (!c || c.projectId !== v.projectId)) throw new Error("颜色款不存在");
      if ((v.colorId ?? null) !== (c?.id ?? null) && v.shots.some((s) => s.stage !== "draft" || s.frameJobId)) throw new Error("已经有镜头确认或出过首帧，不能换颜色款：新建一条视频用新颜色");
      v.colorId = c?.id ?? null;
    }
    if (patch.title !== undefined) v.title = patch.title.trim().slice(0, 60) || v.title;
    if (patch.brief !== undefined) v.brief = patch.brief.slice(0, 1000);
    if (patch.templateId !== undefined) v.templateId = findTemplate(patch.templateId).id;
    if (patch.resolution !== undefined && patch.resolution in VIDEO_USD_PER_SEC) v.resolution = patch.resolution;
    if (patch.sound !== undefined) v.sound = patch.sound === true;
    if (patch.exportSound !== undefined) v.exportSound = patch.exportSound === true;
    if (patch.musicOn !== undefined) v.musicOn = patch.musicOn === true;
    if (patch.conceptId !== undefined) v.conceptId = v.concepts.some((c) => c.id === patch.conceptId) ? patch.conceptId : null;
    if (patch.shots) {
      const jobs = listJobs(videoId);
      const keep = new Set(patch.shots.map((s) => s.id));
      const removed = v.shots.filter((s) => !keep.has(s.id));
      if (removed.some((s) => jobs.some((j) => j.shotId === s.id && (j.status === "submitting" || j.status === "submitted")))) throw new Error("生成中的镜头不能删除");
      const old = v.shots;
      const next = patch.shots.slice(0, 16).map((s) => cleanShot(s, old.find((p) => p.id === s.id)));
      // 开头被删了，它切镜后的第二段也一起删，不留看不见的镜头
      const kept = next.filter((s) => !s.hook?.partOf || next.some((x) => x.id === s.hook!.partOf));
      await trashShots(v, v.shots.filter((s) => !kept.some((k) => k.id === s.id)), "删除镜头");
      v.shots = [...kept.filter((s) => s.hook), ...kept.filter((s) => !s.hook)];
      v.hooksReady = true;
      for (const s of v.shots) {
        const p = old.find((x) => x.id === s.id);
        if (p && (p.description !== s.description || p.camera !== s.camera || p.productNote !== s.productNote) && p.framePrompt === s.framePrompt && p.motionPrompt === s.motionPrompt) {
          s.issues = (s.issues ?? []).filter((x) => x.id !== EN_STALE);
          Object.assign(s, zhPrompts(s));
        }
      }
      // 文字改过（或第一次保存）：记下这份文字对应的 3D
      for (const s of v.shots) {
        const p = old.find((x) => x.id === s.id);
        if (p && s.stage === "draft" && parseOp(p.operator).pose !== parseOp(s.operator).pose) s.compFile = null;
        if (!p?.textBasis || TEXT_FIELDS.some((k) => p[k] !== s[k])) s.textBasis = basisOf(s, placeOf(v, s));
      }
    }
    bindScenes(v);
    if (typeof patch.captions === "boolean") v.captions = patch.captions;
    if (patch.exportHooks) v.exportHooks = patch.exportHooks.filter((id) => v.shots.some((s) => s.hook && s.id === id));
    saveShortVideo(v);
    refresh(v);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

const HOOK_LIM: Record<TextField, number> = { description: 600, camera: 200, productNote: 300, framePrompt: 2000, motionPrompt: 1000 };

/** 从 Hook 库写开头剧本（DeepSeek 文字调用 1 次，约 $0.01，不出图）；只返回草稿，用户点“采用”才变成开头镜头 */
type HookDraftPart = { draft: Record<TextField, string>; people: HookPerson[]; who: string[] };
export async function draftHookAction(videoId: string, libId: string, values: Record<string, string>, entry: string, selfie = false, who = ""): Promise<Result<HookDraftPart & { caption: string; notes: string[]; second?: HookDraftPart; selfieName?: string; line?: string; lineZh?: string }>> {
  try {
    const v = load(videoId);
    const lib = getHook(libId);
    if (!lib) throw new Error("Hook 不存在");
    const vals = cleanHookValues(lib, values);
    // 除了选填的都必填：模板示例不能当真价格、真卖点
    const empty = lib.fields.filter((f) => !f.optional && !vals[f.key]);
    if (empty.length) throw new Error(`先填：${empty.map((f) => f.label).join("、")}`);
    const en = HOOK_ENTRIES.find((x) => x.id === entry) ?? HOOK_ENTRIES.find((x) => x.id === lib.entry) ?? HOOK_ENTRIES[0];
    const first = v.shots.find((s) => !s.hook);
    const rig = rigOf(v);
    const base = v.shots.find((s) => s.hook) ?? first;
    const stage = lib.stage ?? DEFAULT_STAGE;
    const cast = castOf(v.families, first?.family ?? 1);
    const filmer = filmerId(v, base ?? {}, cast?.members);
    const members = cast?.members.filter((m) => m.id !== filmer) ?? [];
    const car = lib.scene === "car";
    const selfiePerson = selfie || car ? (cast?.members.find((m) => m.id === who) ?? selfieMember(cast?.members ?? [], filmer)) : undefined;
    const concept = v.concepts.find((c) => c.id === v.conceptId);
    const k = Math.max(0.5, Math.min(2, (rig?.gripY ?? 0.51) / 0.51));
    const caption = fillCaption(lib.caption, vals, getProduct(v.projectId)?.name ?? "");
    const th = videoTheme(v);
    const { data } = await chatJson({
      system:
        'You write the opening hook shot (the first 2-4 seconds) of a North American TikTok product video. Follow the hook recipe and the filled values exactly. The hook must flow straight into the first body shot (nextShot): same location, same people and family, same product color. The holiday is given in holiday and overrides anything written in nextShot; if it is none, there are no holiday decorations, trees, gifts, bows or holiday outfits at all; otherwise the place clearly shows the typical decorations of that holiday, never write that there are no holiday decorations. The camera operator always stays behind the camera and may speak off-screen; never put their hands, arms or other parts in frame. If selfie is true, selfiePerson is an on-screen presenter, not the camera operator. Name the presenter in description and framePrompt but not in people. The presenter faces a mounted phone with hands and arms below the crop, face and shoulders on the right and product behind them on the left. If carScene is true, the first shot happens inside a parked car instead of the usual place: selfiePerson sits in the driver\'s seat with the seat belt on and talks to the mounted phone; the product is NOT in the first shot at all (never mention or show it in description, productNote, framePrompt or motionPrompt, and people is an empty list); carScene overrides where the product goes in a selfie. The product appears only in the second shot. For carScene never write which side of the frame the face is on and never describe clothes (wardrobe comes from the family data). If productEntry says no box, there is no box, packaging or wrapping anywhere in the frame. First decide who is in frame (people), following the story (story, brief, nextShotPeople) and the hook recipe: pick only from family by memberId, never the filmer; at most 3 people; if only one adult is in frame it is the mom (role mom), unless she is the filmer or the family has no mom; only a child can ride the product and at most one rider; return an empty list only when the story and recipe are clearly better with the product alone. presetPeople is the recipe default and only a suggestion. The program places exactly these people in 3D around the product (side = left, right or behind the product) with exactly these poses, and the camera comes from camera3d. Nobody except the rider touches the product: in 3D the people beside it cannot reach the handlebar, seat or frame, so never write them holding, steadying or touching any part of it (looking at it, pointing at it or cheering is fine). Anyone riding follows rideRule exactly in action, actionEn, description and framePrompt: describe exactly these people doing exactly these poses and actions, and nobody else. Frame it like a parent\'s real phone video: the parent stands and holds the phone at chest height, looking slightly down, with the phone\'s normal main camera (no ultra-wide look); the product and child are clearly visible and fill a good part of the frame, with little empty ground below the wheels; an adult beside the product may be cut off by the frame edge; never a wide shot with an adult standing full-length and the product small at their feet. People behave like an unposed home video: they talk to the filmer, look at the child or the product, or adjust something; they never pose, present the product, make sales gestures or (unless selfie) look into the lens. Refer to each person by their family name and role (for example: Maya, the mom). Never describe the age, ethnicity, hair or clothes (they come from the family data). Never write glints, sparkles, glow, shine or lens flare. Name the product and its color only; never describe its logo, lettering, materials or parts (they come from the product photos). Use only product facts from productFacts; never invent features, prices, parts or packaging. The on-screen caption is fixed and added in editing (caption): write the picture so it supports that caption, and never put text into the image. Values marked showsInPicture must be visible in the picture; the others only live in the caption. Return JSON {"people":[{"memberId":"family 里的 memberId","pose":"stand|crouch|ride|point|reach|hold","onProduct":false,"side":"left|right|behind","action":"中文：这个人在做什么，一句话","actionEn":"the same action in English"}],"description":"中文：画面里有谁、在哪、在做什么、产品怎么出场","camera":"中文：机位和景别","productNote":"中文：产品在画面里的状态","framePrompt":"English first-frame image prompt, concrete and visual, max 900 characters","motionPrompt":"English motion prompt for the clip, max 500 characters","line":"only if selfie is true: the one English sentence selfiePerson says to the camera, like talking to a friend (a reaction, a confession or a question that fits THIS hook recipe: for a price hook react to the deal itself), written fresh for this video, never a stock phrase, max 20 words, never just repeat the caption, only facts from productFacts and the filled values, no holiday unless holiday is set; empty string otherwise","lineZh":"台词的中文意思","notes":["中文提醒，最多 3 条"]}. If secondShot is not null, the hook is two shots joined by a hard cut at hook.seconds: everything above describes the first shot; also return "second" with the same fields (people, description, camera, productNote, framePrompt, motionPrompt) for the shot after the cut, following secondShot.recipe, secondShot.camera3d and secondShot.presetPeople, with the same place, family, product color and holiday, never a selfie; the people rules above apply to it too.',
      user: JSON.stringify({
        speechRule: SPOKEN_LANGUAGE_RULE,
        hook: { name: lib.name, recipe: lib.about, productEntry: en.en, seconds: lib.seconds },
        selfie: selfie || car,
        carScene: car,
        selfiePerson: selfiePerson ? { name: selfiePerson.name, role: selfiePerson.role, age: selfiePerson.age } : null,
        secondShot: lib.second
          ? { recipe: lib.second.about, seconds: lib.second.seconds, presetPeople: lib.second.stage.people, camera3d: { distanceM: Math.round(lib.second.stage.dist * k * 10) / 10, heightM: lib.second.stage.camH, lensMm: lib.second.stage.lens, product: VIEW_LABEL[lib.second.stage.view] } }
          : null,
        values: lib.fields.map((f) => ({ label: f.label, value: vals[f.key], showsInPicture: f.visual })),
        caption,
        camera3d: { distanceM: Math.round(stage.dist * k * 10) / 10, heightM: stage.camH, lensMm: stage.lens, product: VIEW_LABEL[stage.view] },
        story: concept ? { title: concept.title, people: concept.people, setting: concept.setting, why: concept.why } : null,
        brief: v.brief || "",
        family: members.map((m) => ({ memberId: m.id, name: m.name, role: m.role, age: m.age })),
        filmer: filmer ? (cast?.members.find((m) => m.id === filmer)?.name ?? filmer) : "unnamed",
        presetPeople: stage.people,
        rideRule: rig?.footY !== undefined ? `the rider sits on the saddle, both hands on the handlebar grips, both feet ON the pedals (never dangling, never on the ground); ${PEDAL_RULE}` : "the rider sits on the saddle, both hands on the handlebar grips, feet on the ground",
        nextShotPeople: first?.layout ? figuresOf(first.layout).map((f) => ({ memberId: f.memberId, kind: f.kind, pose: f.pose, onProduct: f.onProduct, action: f.action })) : [],
        holiday: th.theme && th.theme !== "none" ? th.themeText || th.theme : "none",
        productFacts: productText(v.projectId),
        nextShot: first ? { beat: first.beat, ...Object.fromEntries(TEXT_FIELDS.map((k) => [k, first[k]])) } : null,
      }),
      maxTokens: lib.second ? 5000 : 3000,
      thinking: false,
      timeoutMs: 180_000,
    });
    const d = (data ?? {}) as Record<string, unknown>;
    const textOf = (o: Record<string, unknown>) => Object.fromEntries(TEXT_FIELDS.map((k) => [k, typeof o[k] === "string" ? String(o[k]).trim().replace(/^English:\s*/i, "").slice(0, HOOK_LIM[k]) : ""])) as Record<TextField, string>;
    const draft = textOf(d);
    if (!draft.description || !draft.framePrompt) throw new AiError("AI 没有写出剧本，请重试");
    if (car) {
      for (const k of ["framePrompt", "motionPrompt"] as const) draft[k] = cleanCarDraft(draft[k], "en");
      for (const k of ["description", "camera"] as const) draft[k] = cleanCarDraft(draft[k], "zh");
    }
    const { people: rawPeople, dropped, renames } = cleanHookPeople(d.people, cast?.members, filmer);
    const notes = Array.isArray(d.notes) ? d.notes.filter((n): n is string => typeof n === "string" && !!n.trim()).slice(0, 3).map((n) => renameText(n, renames)) : [];
    const fixNames = (t: Partial<Record<TextField, string>>, r: [string, string][]) => {
      if (r.length) for (const k of Object.keys(t) as TextField[]) if (typeof t[k] === "string") t[k] = renameText(t[k]!, r);
    };
    fixNames(draft, renames);
    const listed = car ? [] : selfiePerson ? rawPeople.filter((x) => x.memberId !== selfiePerson.id) : rawPeople;
    const named = car ? { people: listed, added: [] as string[] } : addNamedPeople(listed, cast?.members?.filter((m) => m.id !== selfiePerson?.id), `${draft.description}\n${draft.framePrompt}`, filmer);
    const people = named.people;
    if (named.added.length) dropped.push(`剧本里写了 ${named.added.join("、")}，出镜名单漏了：已按剧本补进 3D`);
    let second: HookDraftPart | undefined;
    if (lib.second) {
      const d2 = (d.second && typeof d.second === "object" ? d.second : {}) as Record<string, unknown>;
      const draft2 = textOf(d2);
      if (!draft2.description || !draft2.framePrompt) throw new AiError("AI 没写切镜后的第二段，请重试");
      const p2 = cleanHookPeople(d2.people, cast?.members, filmer);
      fixNames(draft2, [...renames, ...p2.renames]);
      dropped.push(...p2.dropped.map((x) => `第二段：${x}`));
      second = { draft: draft2, people: p2.people, who: peopleText(p2.people, cast?.members) };
    }
    return { result: { draft, caption, notes: [...dropped, ...notes].slice(0, 5), people, who: peopleText(people, cast?.members), second, selfieName: selfiePerson?.name, line: selfiePerson ? str(d.line, 200).trim().replace(/^"|"$/g, "") : "", lineZh: selfiePerson ? str(d.lineZh, 200).trim() : "" } };
  } catch (e) {
    return fail(e);
  }
}

/** 采用 Hook 剧本：新建开头（或重写 replaceId 这个开头）。3D 摆位先抄第一个开头，家庭和场地跟正文第一镜（免费） */
export async function adoptHookAction(videoId: string, libId: string, values: Record<string, string>, entry: string, draft: Partial<Record<TextField, string>>, replaceId?: string, people?: unknown, opts?: { selfie?: boolean; line?: string; lineZh?: string; who?: string; second?: { draft: Partial<Record<TextField, string>>; people?: unknown } }): Promise<Result<StudioState & { shotId: string; secondId?: string; fixed?: string[] }>> {
  try {
    const v = load(videoId);
    const lib = getHook(libId);
    if (!lib) throw new Error("Hook 不存在");
    const vals = cleanHookValues(lib, values);
    const hooks = v.shots.filter((s) => s.hook);
    const body = v.shots.filter((s) => !s.hook);
    const old = replaceId ? hooks.find((s) => s.id === replaceId) : undefined;
    if (replaceId && !old) throw new Error("开头不存在");
    if (old && old.stage !== "draft") throw new Error("这个开头构图已确认：要重写剧本先点“退回构图”");
    if (!old && v.shots.length >= 16) throw new Error("镜头太多了（最多 16 个）");
    const text = Object.fromEntries(TEXT_FIELDS.map((k) => [k, str(draft[k], HOOK_LIM[k]).trim()])) as Record<TextField, string>;
    if (!text.description || !text.framePrompt) throw new Error("剧本是空的：先生成剧本");
    const base = old ?? hooks[0] ?? body[0];
    const link = body[0] ?? base;
    const hook: ShotHook = {
      name: old?.hook?.libId === lib.id ? (old.hook.name ?? lib.name) : lib.name,
      libId: lib.id,
      libName: lib.name,
      values: vals,
      entry: HOOK_ENTRIES.some((x) => x.id === entry) ? entry : lib.entry,
      captionTpl: lib.caption,
      visualKeys: lib.fields.filter((f) => f.visual).map((f) => f.key),
      effect: lib.effect,
      ...(lib.scene === "car" || (opts ? opts.selfie : old?.hook?.selfie) ? { selfie: true, line: str(opts ? opts.line : old?.hook?.line, 200).trim(), ...(str(opts ? opts.lineZh : old?.hook?.lineZh, 200).trim() ? { lineZh: str(opts ? opts.lineZh : old?.hook?.lineZh, 200).trim() } : {}), ...(lib.scene === "car" ? { scene: "car" as const } : {}), ...((opts?.who ?? old?.hook?.who) ? { who: str(opts?.who ?? old?.hook?.who, 60) } : {}) } : {}),
    };
    const caption = fillCaption(lib.caption, vals, getProduct(v.projectId)?.name ?? "");
    const s = old
      ? cleanShot({ ...old, ...text, hook, caption }, old)
      : cleanShot({ ...(base ?? {}), ...text, id: undefined, hook, caption, beat: "开头", useSeconds: lib.seconds, trimStart: 0, checkNote: "" });
    // 重写剧本：旧首帧 / 视频和新文字对不上，从卡片上摘掉（进回收站，可恢复）
    if (old) await trashCleared(v, old, "重写开头剧本");
    s.frameJobId = null;
    s.frameCheck = undefined;
    s.videoJobId = null;
    s.trimStart = 0;
    if (!old) {
      s.layout = base?.layout ?? null;
      s.scene = link?.scene ? { ...link.scene } : undefined;
      s.family = link?.family;
      s.special = base?.special;
      v.shots = [...hooks, s, ...body];
    } else v.shots = v.shots.map((x) => (x.id === old.id ? s : x));
    const stage = lib.stage ?? DEFAULT_STAGE;
    let crew = people === undefined ? stage.people : cleanHookPeople(people, castOf(v.families, s.family ?? 1)?.members, filmerId(v, s, castOf(v.families, s.family ?? 1)?.members)).people;
    const me = hook.selfie ? selfieMe(v, s, crew) : null;
    if (me) crew = crew.filter((c) => !me.memberId || c.memberId !== me.memberId);
    // 车里自拍：第一段不用 3D（产品不入镜，3D 里也没有汽车内饰）
    s.layout = hook.scene === "car" ? null : buildHookLayout({ ...stage, people: crew }, (old ?? base)?.layout, rigOf(v)?.gripY ?? 0.51);
    if (me && s.layout) s.layout = applySelfie(s.layout, stage.view, rigOf(v)?.gripY ?? 0.51, me);
    s.useSeconds = lib.seconds;
    const fixed = s.layout ? fitFigureActions(s.layout, rigOf(v)) : [];
    // Hook 的机位高度定了拍摄者姿势：0.9 米就是蹲着拍，不能还写站着
    fitOp(s, me ? (s.layout?.camPos?.[2] ?? stage.camH) : stage.camH, undefined, !!shotScene(v, s)?.sc.outdoor);
    s.compFile = null;
    // 切镜后的第二段：单独一镜（自己的 3D、首帧、视频），换 Hook 时旧的第二段一起换掉
    const oldParts = v.shots.filter((x) => x.hook?.partOf === s.id);
    if (oldParts.some((x) => x.stage !== "draft")) throw new Error("切镜后的第二段构图已确认：先把它退回构图");
    v.shots = v.shots.filter((x) => x.hook?.partOf !== s.id);
    let s2: ShortShot | undefined;
    if (lib.second) {
      const t2 = Object.fromEntries(TEXT_FIELDS.map((k) => [k, str(opts?.second?.draft?.[k], HOOK_LIM[k]).trim()])) as Record<TextField, string>;
      if (!t2.description || !t2.framePrompt) throw new Error("切镜后的第二段剧本是空的：重新生成剧本");
      const prev = oldParts[0];
      s2 = cleanShot({ ...(prev ?? {}), ...t2, id: prev?.id, hook: { name: `${hook.name} · 切镜后`, partOf: s.id }, caption: "", beat: "开头切镜后", useSeconds: lib.second.seconds, operator: s.operator, checkNote: "" }, prev);
      s2.scene = s.scene ? { ...s.scene } : undefined;
      s2.family = s.family;
      s2.special = s.special;
      const crew2 = cleanHookPeople(opts?.second?.people ?? lib.second.stage.people, castOf(v.families, s2.family ?? 1)?.members, filmerId(v, s2, castOf(v.families, s2.family ?? 1)?.members)).people;
      s2.layout = buildHookLayout({ ...lib.second.stage, people: crew2 }, s.layout ?? (old ?? base)?.layout, rigOf(v)?.gripY ?? 0.51);
      fixed.push(...fitFigureActions(s2.layout, rigOf(v)).map((x) => `第二段：${x}`));
      fitOp(s2, lib.second.stage.camH, undefined, !!shotScene(v, s2)?.sc.outdoor);
      s2.compFile = null;
      v.shots.splice(v.shots.indexOf(s) + 1, 0, s2);
    }
    bindScenes(v);
    s.textBasis = basisOf(s, placeOf(v, s));
    if (s2) s2.textBasis = basisOf(s2, placeOf(v, s2));
    v.hooksReady = true;
    saveShortVideo(v);
    refresh(v);
    return { result: { ...state(videoId), shotId: s.id, secondId: s2?.id, fixed } };
  } catch (e) {
    return fail(e);
  }
}

/** 改开头的 Hook 属性：只进字幕的直接改字幕（免费）；影响画面的、画面已经做过，先列出费用让用户确认，再退回构图 */
/** 自拍开头：拿手机的人入镜说台词，强制开声音。改自拍要先退回构图（画面里多了一个人）；只改台词随时可以 */
export async function setHookSelfieAction(videoId: string, shotId: string, selfie: boolean, line: string): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    if (!s?.hook) throw new Error("开头不存在");
    if (!selfie && s.hook.scene === "car") throw new Error("车里自拍必须是自拍");
    if (Boolean(s.hook.selfie) !== selfie && (s.stage !== "draft" || s.frameJobId)) throw new Error("这个开头已经出过首帧或确认了构图：要改自拍，先点“退回构图”");
    if (listJobs(videoId).some((j) => j.shotId === s.id && (j.status === "submitting" || j.status === "submitted"))) throw new Error("这个开头正在生成，等生成完再改");
    const { selfie: _s, line: _l, lineZh: _z, ...rest } = s.hook;
    void _s;
    void _l;
    const toggled = Boolean(s.hook.selfie) !== selfie;
    const nl = str(line, 200).trim();
    // 手改了台词，AI 写的中文意思就对不上了，清掉
    s.hook = selfie ? { ...rest, selfie: true, line: nl, ...(_z && nl === (_l ?? "").trim() ? { lineZh: _z } : {}) } : rest;
    // 3D 跟着改：开自拍 = 拿手机的人摆到镜头前；关自拍 = 去掉他，摄影机回到 Hook 预设机位
    if (toggled && s.layout) {
      const previous = s.layout;
      const stage = (s.hook.libId ? getHook(s.hook.libId)?.stage : undefined) ?? DEFAULT_STAGE;
      const grip = rigOf(v)?.gripY ?? 0.51;
      if (selfie) s.layout = applySelfie(s.layout, stage.view, grip, selfieMe(v, s, []));
      else {
        const cam = buildHookLayout({ ...stage, people: [] }, s.layout, grip);
        s.layout = { ...s.layout, lens: cam.lens, camPos: cam.camPos, lookAt: cam.lookAt, figures: (s.layout.figures ?? []).filter((f) => f.id !== "self"), source: cam.source };
      }
      s.layout = rebaseCameraPath(s.layout, previous, selfie);
      s.compFile = null;
    }
    saveShortVideo(v);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

/** 旧镜头可以在工作台把运镜转为关键帧 */
export async function setShotMoveAction(videoId: string, shotId: string, kind: string, amount: number): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    if (!s) throw new Error("镜头不存在");
    if (!s.layout) throw new Error("这一镜还没有 3D 机位：先在 3D 里摆好");
    const ok: SetMove["kind"][] = s.hook?.selfie ? ["static"] : ["static", "handheld", "push", "pull", "orbitL", "orbitR", "rise", "lower"];
    if (!ok.includes(kind as SetMove["kind"])) throw new Error(s.hook?.selfie ? "对镜讲解用架好的手机，机位固定" : "运镜不存在");
    if (listJobs(videoId).some((j) => j.shotId === s.id && (j.status === "submitting" || j.status === "submitted"))) throw new Error("这一镜正在生成，等生成完再改");
    if (s.layout.cameraPath) throw new Error("这一镜已有运镜关键帧，请到 3D 时间轴修改");
    const move = { kind: kind as SetMove["kind"], amount: kind === "static" ? 0 : Math.min(1, Math.max(0.1, Number(amount) || 0.5)) };
    if (s.stage === "draft" && s.hook?.scene !== "car") {
      const next = cameraStart({ ...s.layout, move, cameraPath: cameraPreset(s.layout, move, s.hook?.selfie) }, Boolean(s.hook?.selfie));
      if (JSON.stringify(cameraPose(next)) !== JSON.stringify(cameraPose(s.layout))) s.compFile = null;
      s.layout = next;
    } else {
      s.layout = { ...s.layout, move };
    }
    saveShortVideo(v);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

/** 这一镜首帧用哪个模型：只影响下一次出首帧，已出的首帧不动；改动记操作日志 */
export async function setShotFrameModelAction(videoId: string, shotId: string, id: string): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    if (!s) throw new Error("镜头不存在");
    const to = SHORT_FRAME_MODELS.find((m) => m.id === id);
    if (!to) throw new Error("没有这个首帧模型");
    if (s.stage === "accepted") throw new Error("已采用的镜头不用再出首帧：要重做，先点“退回返工”");
    if (listJobs(videoId).some((j) => j.shotId === s.id && (j.status === "submitting" || j.status === "submitted"))) throw new Error("这一镜正在生成，等生成完再改");
    const from = frameModelOf(s);
    if (from.id === to.id) return { result: state(videoId) };
    s.frameModel = to.id;
    saveShortVideo(v);
    logAction(await currentActor(), { action: "换首帧模型", projectId: v.projectId, videoId, shotId, model: to.model, detail: `首帧模型 ${from.label} → ${to.label}` });
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

/** 自拍出镜的人：从这条视频的家庭成员里选（写剧本、摆 3D、出图、看图检查都用这个人） */
export async function setHookWhoAction(videoId: string, shotId: string, memberId: string): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    if (!s?.hook?.selfie) throw new Error("先勾上自拍");
    if (s.stage !== "draft") throw new Error("这个开头已经确认了构图：要换人，先点“退回构图”");
    if (listJobs(videoId).some((j) => j.shotId === s.id && (j.status === "submitting" || j.status === "submitted"))) throw new Error("这个开头正在生成，等生成完再改");
    const members = castOf(v.families, s.family ?? 1)?.members ?? [];
    const m = memberId ? members.find((x) => x.id === memberId) : undefined;
    if (memberId && !m) throw new Error("家里没有这个人");
    const { who: _w, ...rest } = s.hook;
    void _w;
    s.hook = m ? { ...rest, who: m.id } : rest;
    if (s.layout?.figures?.some((f) => f.id === "self")) {
      const me = selfieMe(v, s, []);
      s.layout = { ...s.layout, figures: s.layout.figures.map((f) => (f.id === "self" ? { ...f, memberId: me.memberId } : f)) };
      s.compFile = null;
    }
    saveShortVideo(v);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

export async function setHookValuesAction(videoId: string, shotId: string, values: Record<string, string>, confirmed = false): Promise<Result<{ confirm?: string; state?: StudioState; rewrite?: boolean }>> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    const h = s?.hook;
    if (!s || !h?.libId) throw new Error("这个开头不是从 Hook 库来的");
    const vals = Object.fromEntries(Object.keys(h.values ?? {}).map((k) => [k, str(values[k] ?? h.values?.[k], 200).trim()]));
    const changed = Object.keys(vals).filter((k) => vals[k] !== h.values?.[k]);
    if (!changed.length) {
      // 没改属性也按最新规则重算一次字幕（比如产品名只留英文），旧开头点“保存属性”就能修好
      const cap = h.captionTpl ? fillCaption(h.captionTpl, vals, getProduct(v.projectId)?.name ?? "") : s.caption;
      if (cap !== s.caption) {
        s.caption = cap;
        saveShortVideo(v);
      }
      return { result: { state: state(videoId) } };
    }
    if (listJobs(videoId).some((j) => j.shotId === s.id && (j.status === "submitting" || j.status === "submitted"))) throw new Error("这个开头正在生成，等生成完再改");
    const visual = changed.filter((k) => h.visualKeys?.includes(k));
    const made = s.stage !== "draft" || !!s.frameJobId || !!s.videoJobId;
    if (visual.length && s.stage === "accepted") throw new Error("这个开头已采用：要改影响画面的属性，先点“退回返工”");
    if (visual.length && made && !confirmed) {
      const lib = getHook(h.libId);
      const names = visual.map((k) => lib?.fields.find((f) => f.key === k)?.label ?? k).join("、");
      const usd = frameModelOf(s).usd + (s.videoJobId ? Math.max(VIDEO_MIN_SEC, s.genSeconds) * videoUsdPerSec(s, v.resolution) : 0);
      return { result: { confirm: `改了影响画面的属性（${names}），开头「${h.name}」已经做过的画面要退回构图、重写剧本再重做：\n剧本 DeepSeek 约 $0.01 + 重做大约 $${usd.toFixed(2)}（每次生成照样先审批）。已经生成的画面会留在历史里。` } };
    }
    s.hook = { ...h, values: vals };
    if (h.captionTpl) s.caption = fillCaption(h.captionTpl, vals, getProduct(v.projectId)?.name ?? "");
    if (visual.length && made) s.stage = "draft";
    saveShortVideo(v);
    refresh(v);
    return { result: { state: state(videoId), rewrite: visual.length > 0 } };
  } catch (e) {
    return fail(e);
  }
}

/** 把改好属性的开头另存成 Hook 库里的新 Hook（示例值换成这条视频填的值，免费） */
export async function saveHookAsLibAction(videoId: string, shotId: string, name: string): Promise<Result<string>> {
  try {
    await requireAdmin();
    const v = load(videoId);
    const h = v.shots.find((x) => x.id === shotId)?.hook;
    const lib = h?.libId ? getHook(h.libId) : null;
    if (!h || !lib) throw new Error("这个开头的 Hook 已经不在库里了");
    const nm = str(name, 40).trim();
    if (!nm) throw new Error("名字不能为空");
    const entry = HOOK_ENTRIES.find((x) => x.id === h.entry)?.id ?? lib.entry;
    return { result: createHook({ name: nm, about: lib.about, use: lib.use, seconds: lib.seconds, entry, caption: lib.caption, fields: lib.fields.map((f) => ({ ...f, example: h.values?.[f.key] || f.example })), stage: lib.stage, effect: lib.effect, second: lib.second ?? null, selfie: Boolean(h.selfie) }) };
  } catch (e) {
    return fail(e);
  }
}

/** 删除一个开头（已采用、正在生成的不能删；生成过的画面留在历史里） */
export async function deleteHookShotAction(videoId: string, shotId: string): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    if (!s?.hook) throw new Error("只能删除开头镜头");
    // 删开头连切镜后的第二段一起删
    const gone = s.hook.partOf ? [s] : hookParts(v, s);
    if (gone.some((x) => x.stage === "accepted")) throw new Error("这个开头已采用：先点“退回返工”再删");
    if (listJobs(videoId).some((j) => gone.some((x) => x.id === j.shotId) && (j.status === "submitting" || j.status === "submitted"))) throw new Error("这个开头正在生成，等生成完再删");
    await trashShots(v, gone, "删除开头");
    v.shots = v.shots.filter((x) => !gone.includes(x));
    v.exportHooks = (v.exportHooks ?? []).filter((x) => x !== shotId);
    saveShortVideo(v);
    refresh(v);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

/** 新建一个开头：文字和 3D 摆位先抄第一个开头，家庭和场地跟正文第一镜，保证接得上（免费） */
export async function addHookAction(videoId: string): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const hooks = hooksOf(v);
    const body = v.shots.filter((s) => !s.hook);
    if (v.shots.length >= 16) throw new Error("镜头太多了（最多 16 个）");
    const base = hooks[0] ?? body[0];
    const link = body[0] ?? base;
    // 照抄：Hook 的效果、属性、自拍和切镜后的第二段一起抄；生成记录不抄
    const fresh = { frameJobId: null, videoJobId: null, frameCheck: undefined, videoCheck: undefined, compFile: null } as const;
    const s = cleanShot({ ...(base ?? {}), id: undefined, hook: { ...(base?.hook ?? {}), name: `开头 ${hooks.length + 1}`, partOf: undefined }, beat: "开头", checkNote: "" });
    Object.assign(s, fresh);
    s.layout = base?.layout ?? null;
    s.scene = link?.scene ? { ...link.scene } : undefined;
    s.family = link?.family;
    s.special = base?.special;
    const parts = base?.hook ? v.shots.filter((x) => x.hook?.partOf === base.id) : [];
    const copies = parts.map((p) => {
      const c = cleanShot({ ...p, id: undefined, hook: { ...p.hook!, name: `${s.hook!.name} · 切镜后`, partOf: s.id }, checkNote: "" });
      Object.assign(c, fresh);
      c.layout = p.layout;
      c.scene = p.scene ? { ...p.scene } : undefined;
      c.family = p.family;
      c.special = p.special;
      return c;
    });
    if (v.shots.length + 1 + copies.length > 16) throw new Error("镜头太多了（最多 16 个）");
    v.shots = [...v.shots.filter((x) => x.hook), s, ...copies, ...body];
    bindScenes(v);
    for (const x of [s, ...copies]) x.textBasis = basisOf(x, placeOf(v, x));
    v.hooksReady = true;
    saveShortVideo(v);
    refresh(v);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

/** 没绑场地的镜头：按 room 绑到场地库最新版本，节日跟整条视频 */
const hashOf = (t: string) => [...t].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const pick = <T,>(a: T[], seed: number) => a[seed % a.length];
const OUT_SPOTS = ["the front porch steps", "the garage side of the driveway", "the sidewalk in front of the house", "the side yard by the fence", "the end of the driveway near the mailbox"];
const IN_SPOTS = ["the hallway by the front door", "the corner by the sofa", "near the kitchen island", "by the big window"];
const LIGHTS = ["overcast soft daylight", "late afternoon sun with long soft shadows", "bright midday light", "cool early morning light"];
/** 每条视频换光线和杂物，每个开头换同一个家里的不同角落：背景不再每次一样，看着也更像真实生活 */
function sceneVariation(v: ShortVideo, s: ShortShot, outdoor: boolean): string {
  const vs = hashOf(v.id);
  const hs = s.hook ? hashOf(s.hook.partOf ?? s.id) : vs;
  const spot = s.hook && isExtraHook(v, s) ? `This opening is filmed at ${pick(outdoor ? OUT_SPOTS : IN_SPOTS, hs >>> 5)} of the same home.` : "";
  return [outdoor ? `${pick(LIGHTS, vs)} (overrides any light described later).` : "", spot].filter(Boolean).join(" ");
}

function shotSetDressing(v: ShortVideo, s: ShortShot): string {
  if (s.hook?.scene === "car") return "Parked car interior: seat, seatbelt, headrest, side window and roof.";
  const me = shotScene(v, s);
  return me ? scenePropAllowList(me.sc, me.ver, me.sh) : "";
}

function bindScenes(v: ShortVideo) {
  if (v.shots.every((s) => s.scene)) return;
  const { theme, themeText } = videoTheme(v);
  const scenes = ensureScenes(v.projectId, listShortVideos(v.projectId));
  const base = getScene(legacyShotScene(scenes, v.room).id);
  // 同类（室内 / 户外）场地里按视频随机挑一个：每条视频背景不一样
  const same = base ? scenes.filter((x) => x.outdoor === base.outdoor) : [];
  const sc = same.length ? getScene(pick(same, hashOf(v.id)).id) : base;
  if (!sc) return;
  for (const s of v.shots) if (!s.scene) s.scene = themedScene(sc, sc.versions[sc.versions.length - 1].v, theme, themeText);
}

/** 换整条视频的节日：做过的镜头先列出来让用户确认（退回构图重做），已采用的镜头不自动改 */
/** 换某个家庭位用哪家：已采用的镜头拦下；做过的镜头先列出要重做的和费用，确认后退回构图。人偶的成员绑定清掉 */
export async function setVideoFamilyAction(videoId: string, slot: number, familyId: string | null, confirmed = false): Promise<Result<{ confirm?: string; state?: StudioState }>> {
  try {
    const v = load(videoId);
    const k = String(Math.max(1, Math.min(9, Math.round(slot))));
    if (familyId && !getFamily(familyId)) throw new Error("家庭不存在");
    if ((v.families?.[k] ?? null) === familyId) return { result: { state: state(videoId) } };
    if (listJobs(videoId).some((j) => j.status === "submitting" || j.status === "submitted")) throw new Error("有镜头正在生成，等生成完再换家庭");
    const label = (s: ShortShot) => (s.hook ? `开头「${s.hook.name}」` : `#${v.shots.indexOf(s) + 1}`);
    const changed = v.shots.filter((s) => famOf(s, v) === Number(k));
    const accepted = changed.filter((s) => s.stage === "accepted");
    if (accepted.length) throw new Error(`已采用的镜头 ${accepted.map(label).join("、")} 不会被自动改：要换家庭，先在这些镜头点“退回返工”`);
    const redo = changed.filter((s) => s.stage !== "draft" || s.frameJobId || s.videoJobId);
    // 旧家庭的人名免费换成新家庭的（按角色、大人 / 小孩对应），3D 里绑的人也跟着换
    const was = v.families?.[k] ? getFamily(v.families[k]) : null;
    const now = familyId ? getFamily(familyId) : null;
    const mc = was && now
      ? mapCast(was.members.map((m) => ({ slot: 1, id: m.id, name: m.name, role: m.role, child: m.role === "son" || m.role === "daughter" || m.age < 14, family: was.name })), [{ slot: 1, name: now.name, members: now.members }])
      : null;
    const swaps: Swap[] = mc ? [...mc.swaps, { from: familyWord(was!.name), to: familyWord(now!.name) }] : [];
    const missing = mc ? leftovers(changed.map((s) => ({ label: label(s), text: [s.description, ...(s.layout?.figures ?? []).map((f) => f.action ?? "")].join(" ") })), mc.unmatched) : [];
    const lack = missing.length ? `\n\n新家庭里没有这些人，换完点「让 AI 改写」改这几镜（约 $0.01，会先问你）：\n${missing.join("\n")}` : "";
    if ((redo.length || missing.length) && !confirmed) {
      const usd = redo.reduce((a, s) => a + frameModelOf(s).usd + (s.videoJobId ? Math.max(VIDEO_MIN_SEC, s.genSeconds) * videoUsdPerSec(s, v.resolution) : 0), 0);
      const to = familyId ? getFamily(familyId)!.name : "不指定";
      return { result: { confirm: (redo.length ? `家庭位 ${k} 换成「${to}」以后，这些已经做过的镜头画面里还是原来的人，要退回构图重做：\n${redo.map(label).join("、")}\n\n重做大约 $${usd.toFixed(2)}（每次生成照样先审批）。已经生成的画面会留在历史里。` : `家庭位 ${k} 换成「${to}」。`) + lack } };
    }
    for (const s of changed) {
      if (swaps.length) for (const f of ["caption", ...TEXT_FIELDS] as const) s[f] = swapText(s[f] ?? "", swaps).text;
      if (s.layout?.figures) s.layout.figures = s.layout.figures.map(({ memberId: _m, h: _h, ...f0 }) => {
        const f = swaps.length ? { ...f0, action: f0.action && swapText(f0.action, swaps).text, actionEn: f0.actionEn && swapText(f0.actionEn, swaps).text } : f0;
        return mc?.ids.has(_m ?? "") ? { ...f, memberId: mc.ids.get(_m!) } : (void _h, f);
      });
      if (redo.includes(s)) {
        s.compFile = null;
        s.stage = "draft";
      }
    }
    if (k === "1") v.filmer = undefined;
    for (const s of changed) s.filmer = undefined;
    const fams = { ...(v.families ?? {}) };
    if (familyId) fams[k] = familyId;
    else delete fams[k];
    v.families = Object.keys(fams).length ? fams : undefined;
    saveShortVideo(v);
    refresh(v);
    return { result: { state: state(videoId) } };
  } catch (e) {
    return fail(e);
  }
}

/** 整条视频谁拿手机（家庭位 1 的成员）：做过的镜头先列出来让用户确认，已采用的不自动改 */
export async function setVideoFilmerAction(videoId: string, memberId: string | null, confirmed = false): Promise<Result<{ confirm?: string; state?: StudioState }>> {
  try {
    const v = load(videoId);
    const id = memberId || undefined;
    if (v.filmer === id) return { result: { state: state(videoId) } };
    const who = id ? castOf(v.families, 1)?.members.find((m) => m.id === id) : undefined;
    if (id && id !== "none" && !who) throw new Error("这个人不在这条视频的家庭里");
    if (listJobs(videoId).some((j) => j.status === "submitting" || j.status === "submitted")) throw new Error("有镜头正在生成，等生成完再换拍摄者");
    const label = (s: ShortShot) => (s.hook ? `开头「${s.hook.name}」` : `#${v.shots.indexOf(s) + 1}`);
    const changed = v.shots.filter((s) => s.filmer === undefined);
    const accepted = changed.filter((s) => s.stage === "accepted");
    if (accepted.length) throw new Error(`已采用的镜头 ${accepted.map(label).join("、")} 不会被自动改：要换拍摄者，先在这些镜头点“退回返工”`);
    const redo = changed.filter((s) => s.stage !== "draft" || s.frameJobId || s.videoJobId);
    if (redo.length && !confirmed) {
      const usd = redo.reduce((a, s) => a + frameModelOf(s).usd + (s.videoJobId ? Math.max(VIDEO_MIN_SEC, s.genSeconds) * videoUsdPerSec(s, v.resolution) : 0), 0);
      return { result: { confirm: `拿手机的人换成「${who?.name ?? "不指定"}」以后，这些已经做过的镜头里露出的手、衣服和拍摄高度还是原来的，要退回构图重做：\n${redo.map(label).join("、")}\n\n重做大约 $${usd.toFixed(2)}（每次生成照样先审批）。已经生成的画面会留在历史里。` } };
    }
    for (const s of redo) {
      s.compFile = null;
      s.stage = "draft";
    }
    v.filmer = id;
    saveShortVideo(v);
    refresh(v);
    return { result: { state: state(videoId) } };
  } catch (e) {
    return fail(e);
  }
}

/** 这一镜单独换拿手机的人（"" = 跟视频，"none" = 不指定）；只能改构图草案 */
export async function setShotFilmerAction(videoId: string, shotId: string, filmer: string): Promise<{ error?: string }> {
  try {
    const { v, s } = draftShot(videoId, shotId);
    const f = filmer.trim();
    if (f && f !== "none" && !castOf(v.families, famOf(s, v))?.members.some((m) => m.id === f)) throw new Error("这个人不在这一镜的家庭里");
    s.filmer = f || undefined;
    saveShortVideo(v);
    refresh(v);
    return {};
  } catch (e) {
    return fail(e);
  }
}

export async function setVideoThemeAction(videoId: string, theme: string, themeText = "", confirmed = false): Promise<Result<{ confirm?: string; state?: StudioState }>> {
  try {
    const v = load(videoId);
    const t = findTheme(theme).id;
    const text = t === "custom" ? themeText.trim().slice(0, 300) : "";
    if (t === "custom" && !text) throw new Error("自定义节日要写清楚是什么节日，例如：中秋节，挂灯笼、桌上有月饼");
    if (listJobs(videoId).some((j) => j.status === "submitting" || j.status === "submitted")) throw new Error("有镜头正在生成，等生成完再换节日");
    const scenes = ensureScenes(v.projectId, listShortVideos(v.projectId));
    const cur = videoTheme(v);
    const label = (s: ShortShot) => (s.hook ? `开头「${s.hook.name}」` : `#${v.shots.indexOf(s) + 1}`);
    const shOf = (s: ShortShot) => s.scene ?? legacyShotScene(scenes, v.room, cur.theme);
    const changed = v.shots.filter((s) => {
      const sh = shOf(s);
      return sh.theme !== t || (t === "custom" && (sh.themeText ?? "") !== text);
    });
    const accepted = changed.filter((s) => s.stage === "accepted");
    if (accepted.length) throw new Error(`已采用的镜头 ${accepted.map(label).join("、")} 不会被自动改：要换节日，先在这些镜头点“退回返工”`);
    const redo = changed.filter((s) => s.stage !== "draft" || s.frameJobId || s.videoJobId);
    if (redo.length && !confirmed) {
      const usd = redo.reduce((a, s) => a + frameModelOf(s).usd + (s.videoJobId ? Math.max(VIDEO_MIN_SEC, s.genSeconds) * videoUsdPerSec(s, v.resolution) : 0), 0);
      return {
        result: {
          confirm: `换成「${findTheme(t).label}」以后，这些已经做过的镜头画面里还是旧节日，要退回构图重做：\n${redo.map(label).join("、")}\n\n重做大约 $${usd.toFixed(2)}（每次生成照样先审批）。已经生成的图和视频会留在历史里。\n\n确定要换吗？`,
        },
      };
    }
    const memo = new Map<string, ReturnType<typeof themedScene>>();
    for (const s of changed) {
      const sh = shOf(s);
      const key = `${sh.id}:${sh.v}`;
      let next = memo.get(key);
      if (!next) {
        const sc = getScene(sh.id);
        if (!sc) continue;
        next = themedScene(sc, sh.v, t, text);
        memo.set(key, next);
      }
      s.scene = { ...next };
      s.compFile = null;
      s.stage = "draft";
    }
    v.theme = t;
    v.themeText = text || undefined;
    saveShortVideo(v);
    refresh(v);
    return { result: { state: state(videoId) } };
  } catch (e) {
    return fail(e);
  }
}

/** 用户主动调整预算；不能低于已花费 */
/** 改预算：降低随时可以；提高要写原因（规则和日志在 budget-change.ts） */
export async function setBudgetAction(videoId: string, usd: number | null, reason = "", bigOk = false): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    await applyBudgetChange(v, usd, reason, bigOk);
    refresh(v);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

const CJK = /[\u3400-\u9fff]/;

/** 字幕必须是英文（面向北美）；AI 偶尔会写成中文，发现就再翻译一次 */
/** 手写中文、没有英文提示词时：直接用中文拼出图 / 动作提示词（免费） */
function zhPrompts(s: ShortShot): { framePrompt: string; motionPrompt: string } {
  const frame = [s.description, s.camera && `机位：${s.camera}`, s.productNote && `产品：${s.productNote}`].filter(Boolean).join("\n");
  return { framePrompt: frame.slice(0, 2000), motionPrompt: (s.motionPrompt.trim() && !s.motionPrompt.includes(s.description) ? s.motionPrompt : s.description).slice(0, 1000) };
}

const billOf = (v: ShortVideo, what: string) => ({ projectId: v.projectId, shotCode: v.title, what });

/** 写创意 / 分镜时能用的场地（场景库）：AI 只能从里面挑 */
function placeList(v: ShortVideo) {
  const scenes = ensureScenes(v.projectId, listShortVideos(v.projectId));
  return { scenes, text: scenes.map((x) => `${x.name}（${x.outdoor ? "户外" : "室内"}，${x.description}）`).join("；") };
}

async function ensureEnglish(texts: string[], bill?: { projectId: string; shotCode?: string; what: string }): Promise<string[]> {
  const idx = texts.map((t, i) => (CJK.test(t) ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) return texts;
  const { data } = await chatJson({
    system: "You write on-screen captions for North American TikTok product videos. Translate each caption into short, natural, casual American English (max 12 words). Keep any 'POV:' prefix and any quoted comment keyword. Output json: {\"captions\":[\"...\"]} in the same order.",
    user: JSON.stringify(idx.map((i) => texts[i])),
    maxTokens: 2000,
    thinking: false,
    timeoutMs: 120_000,
    bill: bill && { ...bill, what: "字幕翻成英文" },
  });
  const out = (data as { captions?: unknown[] })?.captions;
  const next = [...texts];
  idx.forEach((i, k) => {
    const t = Array.isArray(out) && typeof out[k] === "string" ? (out[k] as string).slice(0, 160) : "";
    if (t && !CJK.test(t)) next[i] = t;
  });
  return next;
}

export async function aiConceptsAction(videoId: string): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    requirePackaging(v.projectId, v.templateId);
    const t = findTemplate(v.templateId);
    const others = listShortVideos(v.projectId)
      .filter((x) => x.id !== v.id)
      .flatMap((x) => x.concepts.filter((c) => c.id === x.conceptId).map((c) => `${c.title}（${c.hookCaption}）`));
    const fam = castOf(v.families, 1);
    const th = videoTheme(v);
    const { system, user } = shortConceptPrompt(t, productText(v.projectId), v.brief, others, {
      cast: fam ? `${fam.name}：${fam.members.map((m) => `${m.name}（${m.role}）`).join("、")}` : undefined,
      holiday: th.theme === "custom" ? th.themeText || "自定义节日" : findTheme(th.theme).label,
      places: placeList(v).text,
    });
    const { data } = await chatJson({ system, user, maxTokens: 8000, thinking: false, timeoutMs: 180_000, bill: billOf(v, "写创意") });
    const list = (data as { concepts?: Partial<ShortConcept>[] })?.concepts;
    if (!Array.isArray(list) || !list.length) throw new AiError("AI 没有返回创意，请重试");
    v.concepts = list.slice(0, 5).map((c) => ({
      id: randomUUID().slice(0, 8),
      title: str(c.title, 60),
      hookCaption: str(c.hookCaption, 160),
      ctaCaption: str(c.ctaCaption, 160),
      audience: str(c.audience, 200),
      setting: str(c.setting, 300),
      people: str(c.people, 400),
      why: str(c.why, 300),
    }));
    const caps = await ensureEnglish(v.concepts.flatMap((c) => [c.hookCaption, c.ctaCaption]), billOf(v, ""));
    v.concepts.forEach((c, i) => {
      c.hookCaption = caps[i * 2];
      c.ctaCaption = caps[i * 2 + 1];
    });
    v.conceptId = null;
    saveShortVideo(v);
    refresh(v);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

export async function aiShotsAction(videoId: string): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const c = v.concepts.find((x) => x.id === v.conceptId);
    if (!c) throw new Error("先选一个创意");
    requirePackaging(v.projectId, v.templateId);
    const jobs = listJobs(videoId);
    if (jobs.some((j) => j.status !== "failed")) throw new Error("这条视频已经花过钱，重新生成分镜会让已生成素材作废；请新建一条视频");
    const t = findTemplate(v.templateId);
    const fam = castOf(v.families, 1);
    const cast = fam ? `${fam.name}：${fam.members.map((m) => `${m.name}（${m.role}）`).join("、")}` : "";
    const places = placeList(v);
    const { system, user } = shortShotsPrompt(t, productText(v.projectId), c, v.resolution, t.look, cast, places.text);
    const { data } = await chatJson({ system, user, maxTokens: 12_000, thinking: false, timeoutMs: 240_000, bill: billOf(v, "写分镜") });
    const list = (data as { shots?: Partial<ShortShot>[] })?.shots;
    if (!Array.isArray(list) || !list.length) throw new AiError("AI 没有返回分镜，请重试");
    v.shots = list.slice(0, 8).map((s, i) => cleanShot({ ...s, id: undefined, hook: i === 0 ? { name: "原版" } : undefined }));
    // 每镜按 AI 选的场地绑场景库；分镜里的「爸爸」「妈妈」换成家人名字
    const th = videoTheme(v);
    v.shots.forEach((s, i) => {
      const sc = places.scenes.find((x) => x.name === str((list[i] as { place?: unknown })?.place, 40).trim());
      const full = sc ? getScene(sc.id) : null;
      if (full) s.scene = themedScene(full, full.versions[full.versions.length - 1].v, th.theme, th.themeText);
      if (fam) s.description = nameRoles(s.description, fam.members);
    });
    v.shots.forEach((s, i) => {
      if (i > 0 && !s.operator) s.operator = defaultOperator(s);
    });
    v.hooksReady = true;
    v.exportHooks = [];
    const caps = await ensureEnglish(v.shots.map((s) => s.caption), billOf(v, ""));
    v.shots.forEach((s, i) => (s.caption = caps[i]));
    v.room = guessRoom(c.setting);
    bindScenes(v);
    unifyVideoScenes(v);
    v.budgetUsd = null;
    saveShortVideo(v);
    refresh(v);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

/** 对照新旧版本后标记返工问题：只有出了新版本才能标 */
export async function issueStatusAction(videoId: string, shotId: string, issueId: string, status: "open" | "fixed" | "still"): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    const it = s?.issues?.find((x) => x.id === issueId);
    if (!s || !it) throw new Error("问题不存在");
    if (s.stage !== "video_ready" || !s.videoJobId || s.videoJobId === it.fromJobId) throw new Error("要等新版视频出来，和旧版对照后再标");
    it.status = status;
    saveShortVideo(v);
    refresh(v);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

/** 返工问题的范围：只管这一镜 / 整条视频都要注意。免费，不改镜头状态 */
export async function issueScopeAction(videoId: string, shotId: string, issueId: string, scope: "shot" | "video"): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    const it = s?.issues?.find((x) => x.id === issueId);
    if (!s || !it) throw new Error("问题不存在");
    if ((it.scope ?? "shot") === scope) return { result: state(videoId) };
    it.scope = scope;
    if (scope === "video") addRule(v.projectId, { layer: "process", level: "warn", text: `短视频返工问题（整条视频都要注意）：${it.text}`, source: `${v.title} #${v.shots.indexOf(s) + 1}` });
    saveShortVideo(v);
    refresh(v);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

export type StageAction = "confirm_comp" | "reopen_comp" | "frame_ok" | "frame_ok_force" | "frame_reject" | "frame_restore" | "accept" | "accept_force" | "rework";

function balanceBikeBlock(v: ShortVideo, s: ShortShot): string {
  if (s.endCard || s.hook?.scene === "car") return "";
  const product = getProduct(v.projectId);
  if (rideKindOf(product?.rideKind, product?.category) !== "balance") return "";
  const l = s.layout;
  if (!l) return "先在 3D 里摆好平衡车并保存构图。";
  const place = shotScene(v, s);
  return unsupportedBalanceBike({
    figures: figuresOf(l), bike: l.bike, bikeYaw: l.bikeYaw ?? 0,
    bikeLift: l.bikeLift ?? 0, bikePitch: l.bikePitch ?? 0, bikeRoll: l.bikeRoll ?? 0, bikeGround: l.bikeGround ?? 0,
  }, rigOf(v), place ? activeItems(place.ver.items, place.sh.theme) : []);
}

/** 关口动作：只有这里能改变镜头的关口状态 */
export async function shotStageAction(videoId: string, shotId: string, action: StageAction, note = "", issueScope: "shot" | "video" = "shot"): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    if (!s) throw new Error("镜头不存在");
    const busy = listJobs(videoId).some((j) => j.shotId === shotId && (j.status === "submitting" || j.status === "submitted"));
    if (busy) throw new Error("本镜有任务在生成中");
    const need = (ok: boolean, msg: string) => {
      if (!ok) throw new Error(msg);
    };
    switch (action) {
      case "confirm_comp": {
        need(s.stage === "draft", "构图已确认过");
        need(!waitingFor(v, s.id), `按顺序做：先把 #${waitingFor(v, s.id)} 做到“采用”`);
        need(s.description.trim().length > 0, "「画面」还没写：用一句中文写这一镜拍什么");
        if (s.framePrompt.trim().length <= 20) Object.assign(s, zhPrompts(s));
        need(!!s.hook?.selfie || !filmerId(v, s, castOf(v.families, s.family ?? 1)?.members) || !(s.layout?.figures ?? []).some((f) => f.memberId === filmerId(v, s, castOf(v.families, s.family ?? 1)?.members)), "拿手机的人不能同时出现在画面里：换一个人拍，或者把这个人偶换成别人");
        need(s.hook?.scene === "car" || (!!s.layout && !!s.compFile && fs.existsSync(path.join(videoDir(v.projectId, v.id), s.compFile))), "先在 3D 布景里摆好机位，并保存 3D 构图");
        const physicsBlock = balanceBikeBlock(v, s);
        need(!physicsBlock, physicsBlock);
        s.stage = "comp_ok";
        break;
      }
      case "reopen_comp":
        need(s.stage !== "accepted", "已采用的镜头请先退回返工");
        s.stage = "draft";
        break;
      case "frame_ok":
      case "frame_ok_force": {
        need(s.stage === "frame_ready" && !!s.frameJobId, "还没有待检查的首帧");
        const fc = s.frameCheck?.jobId === s.frameJobId ? s.frameCheck : undefined;
        need(!fc?.issues.some(isFilmerHandIssue), "手或胳膊入镜了：请点「重出首帧」，不要用这张做视频。");
        need(action === "frame_ok_force" || !fc || fc.pass || !!fc.failed, `看图检查没过：${fc?.issues.join("；")}。确认没问题请点“我看过了，仍然通过”`);
        if (action === "frame_ok_force" && fc?.issues.some((x) => x.startsWith("别家商标："))) {
          const a = await currentActor();
          need(a.role === "admin", "衣服或鞋上有别家商标，要重出首帧，不能直接通过");
          need(note.trim().length >= 4, "只有管理员确认是误报才能放行，请写一句原因");
          logAction(a, { action: "管理员放行别家商标误报", projectId: v.projectId, videoId, shotId, detail: `${fc.issues.filter((x) => x.startsWith("别家商标：")).join("；")} → ${note.trim()}` });
        }
        // 规则 #1：产品必须和实物一模一样。零件不符只有管理员能放行（比如确认是被人挡住的误报），并写明原因
        if (action === "frame_ok_force" && fc?.product?.length) {
          const a = await currentActor();
          need(a.role === "admin", `产品和实物不一致：${fc.product.join("；")}。请重出首帧；确认是误报要管理员登录后放行`);
          need(note.trim().length >= 4, "写一句为什么放行（例如：靠背被孩子挡住，看不到孔）");
          logAction(a, { action: "管理员放行车不一致", projectId: v.projectId, videoId, shotId, detail: `${fc.product.join("；")} → ${note.trim()}` });
        }
        s.stage = "frame_ok";
        break;
      }
      case "frame_reject":
        need(s.stage === "frame_ready" || s.stage === "frame_ok", "当前没有可退回的首帧");
        s.stage = "comp_ok";
        break;
      case "frame_restore": {
        // 退回首帧后又不想重出：3D 构图没动过，就把上一张首帧拿回来
        const fj = listJobs(videoId).find((j) => j.id === s.frameJobId);
        need(s.stage === "comp_ok" && fj?.status === "completed", "没有上一张首帧可以用回");
        need(compSavedAt(s.compFile) <= Date.parse(fj!.createdAt), "3D 构图改过了，上一张首帧对不上，要重出");
        s.stage = "frame_ready";
        break;
      }
      case "accept":
      case "accept_force": {
        need(s.stage === "video_ready" && !!s.videoJobId, "还没有待审的视频");
        need(!(s.issues ?? []).some((x) => x.status === "open"), "还有返工问题没对照：对照新旧版本逐条点“已解决”或“仍存在”后才能采用");
        need(action === "accept_force" || !(s.issues ?? []).some((x) => x.status === "still"), "有返工问题还在：确认要用这一版请点“问题还在，仍然采用”");
        const vc = s.videoCheck?.jobId === s.videoJobId ? s.videoCheck : undefined;
        need(!vc?.issues.some(isFilmerHandIssue), "手或胳膊入镜了：请点「重出视频」，不要采用这一版。");
        need(action === "accept_force" || !vc || vc.pass || !!vc.failed, `视频检查没过：${vc?.issues.join("；")}。确认没问题请点“我看过了，仍然采用”`);
        s.stage = "accepted";
        break;
      }
      case "rework": {
        need(s.stage === "video_ready" || s.stage === "accepted", "当前没有可返工的视频");
        const items = note.split(/[；;\n]+/).map((x) => x.trim()).filter(Boolean);
        need(items.length > 0, "返工要写清楚问题（多条用分号隔开），新版本出来后逐条对照");
        // 上一轮“仍存在”的问题，下一版还要再对照
        for (const it of s.issues ?? []) if (it.status === "still") Object.assign(it, { status: "open", fromJobId: s.videoJobId });
        s.issues = [...(s.issues ?? []), ...items.map((text) => ({ id: randomUUID().slice(0, 8), text: text.slice(0, 200), fromJobId: s.videoJobId, status: "open" as const, scope: issueScope }))];
        if (issueScope === "video") for (const text of items) addRule(v.projectId, { layer: "process", level: "warn", text: `短视频返工问题（整条视频都要注意）：${text.slice(0, 200)}`, source: `${v.title} #${v.shots.indexOf(s) + 1}` });
        s.stage = "frame_ok";
        break;
      }
    }
    if (note.trim()) s.checkNote = note.trim().slice(0, 400);
    saveShortVideo(v);
    await auditStage(v, s, action, note);
    refresh(v);
    void autopilotTick(videoId);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

const FRAME_STYLE: Record<string, string> = {
  ugc: "Vertical 9:16 photo snapped on a parent's phone, slightly tilted, imperfect casual framing, a candid mid-action moment, not posed. A real lived-in American home, not a showroom or catalog: slightly worn and uneven things, ordinary mixed light, phone-camera exposure with mild noise, no catalog styling, no perfect symmetry. Ordinary-looking real people with true-to-life skin, hair and fabrics and relaxed everyday expressions unless the shot asks for a specific reaction. Clothes and shoes carry no visible brand logos. Flat everyday daylight, no sunbeams or golden rim light, muted true-to-life colors, no HDR look. Photorealistic, not staged, no cinematic grading.",
  cinematic: "Vertical 9:16 cinematic film still, shot on cinema camera, motivated lighting, shallow depth of field, fine film grain. Photorealistic.",
};

const SELFIE_STYLE = "Vertical 9:16 smartphone mounted camera photo with phone-video framing: slight wide-angle look, everything in focus (no shallow depth of field), natural daylight, true-to-life skin and fabrics, casual and unposed. Photorealistic, not cinematic, no film grain.";

/** 本镜场地（旧数据没有就按 video.room 迁移到场地库 v1） */
function shotScene(v: ShortVideo, s: ShortShot) {
  if (v.studioProductOnly && !s.scene) return null;
  const scenes = ensureScenes(v.projectId, listShortVideos(v.projectId));
  const sh = s.scene ?? legacyShotScene(scenes, v.room, videoTheme(v).theme);
  const sc = getScene(sh.id);
  return sc ? { sc, ver: versionOf(sc, sh.v), sh } : null;
}

function shotOccasion(v: ShortVideo, s: ShortShot) {
  const { theme, themeText } = s.scene ?? videoTheme(v);
  return { theme: findTheme(theme).id, themeText };
}

/** 这一镜实际用的家庭位：模板照抄来的第 2 家没选，就跟 castOf 一样算第 1 家 */
const famOf = (s: ShortShot, v: Pick<ShortVideo, "families">) => {
  const k = s.family ?? 1;
  return k !== 1 && !v.families?.[String(k)] ? 1 : k;
};

/** 场地 / 镜头特殊要求 */
function specialText(v: ShortVideo, s: ShortShot): string {
  const sc = shotScene(v, s)?.sc;
  return [sc?.special.trim(), s.special?.trim()].filter(Boolean).map((x) => `Special requirements (must follow): ${x}`).join("\n");
}

/** 选了颜色款：产品颜色以该颜色款的实物照为准 */
function colorText(v: ShortVideo): string {
  const c = v.colorId ? getColor(v.colorId) : null;
  return c ? `Product color variant "${c.name}": the product reference photos show this exact color version; match every colored part, finish and sticker to them, not to any other color.` : "";
}

interface RefPart {
  text: string;
  /** 发的是哪张产品照（附带照去重用） */
  src?: string;
  file: () => Promise<string | null>;
}

const stillOf = async (v: ShortVideo, shot: ShortShot) => {
  const src = shotClipPath(v, shot);
  if (!src || !fs.existsSync(src)) throw new Error("参考镜头的视频文件不存在，无法做连续性参考");
  return lastFrame(src, path.join(videoDir(v.projectId, v.id), `last-${shot.videoJobId}.png`));
};

/**
 * 首帧参考图（按顺序编号）：3D 构图 → 同角度产品渲染 → 连续性参考。
 * 同场地同家庭：上一镜画面（人和房间）；回到旧场地：该场地最后一个已采用镜头（只看房间）；
 * 同一家人换场地：该家庭最后一个已采用镜头（只看人）；新场地有空场景参考图就用它；另一个家庭不带旧演员。
 */
/** 和本镜产品朝向最接近的真实产品照（按上传时标的角度），让出图照着实物画零件 */
const MIRROR_TXT = "This photo is the product's other side flipped left-to-right (both sides are built the same): copy its shapes only; any lettering on it reads backwards, so write the logo normally as on the logo close-up.";
const LOGO_TXT = "is the real logo close-up: the lettering on the product must read exactly like this, left to right, never mirrored, even where a flipped photo above shows it backwards.";
const NO_EXTRA = "Add nothing to the product that is not in its real photos: no extra parts such as a push handle, and no extra badges, emblems, reflectors, lights, stickers or text; plain surfaces stay plain.";
const mirrorFile = (f: string) => path.join(path.dirname(f), `mirror-${path.basename(f)}`);

/** 有角度的实物照；产品左右一样时，左/右面的照片再翻转一份当另一面 */
function sidePhotos(projectId: string): { angle: string; file: string; mirrored?: boolean }[] {
  const real = listAssets(projectId)
    .filter((a) => (a.kind === "product_photo" || a.kind === "white_photo") && a.angle && fs.existsSync(assetPath(a)))
    .map((a) => ({ angle: a.angle, file: assetPath(a) }));
  if (getProduct(projectId)?.symmetric !== "yes") return real;
  return [...real, ...real.flatMap((p) => {
    const m = mirrorAngle(p.angle);
    return m && fs.existsSync(mirrorFile(p.file)) ? [{ angle: m, file: mirrorFile(p.file), mirrored: true }] : [];
  })];
}

/** T 形车把的产品：从正后/正前方实物照裁出车把（去白边后取上面 30%），单独发给出图和检查 */
const hasTBar = (projectId: string) => {
  const geo = getProduct(projectId)?.bible.find((f) => f.key === "geometry");
  return !!geo && !geo.needsConfirmation && T_BAR_RE.test(geo.value);
};

function handlebarRef(projectId: string): { file: string; src: string; from: "behind" | "front" } | null {
  if (!hasTBar(projectId)) return null;
  const photos = listAssets(projectId)
    .filter((a) => (a.kind === "product_photo" || a.kind === "white_photo") && a.angle && fs.existsSync(assetPath(a)))
    .map((a) => ({ angle: a.angle!, kind: a.kind, id: a.id, src: assetPath(a) }));
  const p = handlebarSource(photos);
  return p ? { file: path.join(cadDir(projectId), "short-refs", `handlebar-${p.id.slice(0, 8)}.png`), from: p.from, src: p.src } : null;
}

async function ensureHandlebar(projectId: string) {
  const r = handlebarRef(projectId);
  if (!r || fs.existsSync(r.file)) return;
  try {
    const t = await sharp(r.src).trim({ background: "#ffffff", threshold: 25 }).toBuffer({ resolveWithObject: true });
    fs.mkdirSync(path.dirname(r.file), { recursive: true });
    await sharp(t.data).extract({ left: 0, top: 0, width: t.info.width, height: Math.max(1, Math.round(t.info.height * 0.3)) }).png().toFile(r.file);
  } catch {
    // 裁不出来就不发这张，别的参考图照旧
  }
}

const readyHandlebar = (projectId: string) => {
  const r = handlebarRef(projectId);
  return r && fs.existsSync(r.file) ? r : null;
};

async function ensureMirrors(projectId: string) {
  await ensureHandlebar(projectId);
  if (getProduct(projectId)?.symmetric !== "yes") return;
  for (const p of sidePhotos(projectId))
    if (!p.mirrored && mirrorAngle(p.angle) && !fs.existsSync(mirrorFile(p.file))) await sharp(p.file).flop().toFile(mirrorFile(p.file));
}

function sameSidePhoto(v: ShortVideo, s: ShortShot): { file: string; note: string; mirrored?: boolean } | null {
  const pv = s.layout?.bike ? productView(s.layout) : null;
  if (!pv) return null;
  const a = nearestPhoto(pv, sidePhotos(v.projectId));
  return a ? { file: a.file, mirrored: a.mirrored, note: `${photoFacingNote(pv, a.angle)}${a.mirrored ? ` ${MIRROR_TXT}` : ""}` } : null;
}

/** 画面里每个人都绑了家人、都有带衣服的定妆照 */
function castCovered(v: ShortVideo, s: ShortShot): boolean {
  const figs = s.layout ? figuresOf(s.layout) : [];
  const ps = castPortraits(v, s);
  return figs.length > 0 && figs.length <= 4 && figs.every((f) => f.memberId) && ps.length === figs.length && ps.every((p) => p.text.includes("Same clothes too"));
}

function refPlan(v: ShortVideo, s: ShortShot): RefPart[] {
  const out: RefPart[] = [];
  // 车里自拍：只发出镜的人在别的镜头里的首帧（认脸、发型、衣服），不发 3D 和产品
  if (s.hook?.scene === "car") {
    const id = selfieId(v, s);
    // 家庭库有采用的定妆照就用它认脸（比别的镜头的首帧干净）
    const pr = id ? portraitRef(v, s, id, selfieWho(v, s)) : null;
    if (pr) return [pr];
    const ref = id ? v.shots.find((x) => x !== s && x.frameJobId && ["frame_ok", "video_ready", "accepted"].includes(x.stage) && (x.layout?.figures ?? []).some((f) => f.memberId === id)) : undefined;
    if (ref)
      out.push({
        text: `is a photo of ${selfieWho(v, s)} from another shot of this video. Use it only for identity: the same face, age, hair and clothes. Ignore its place, the product and everyone else in it.`,
        file: async () => {
          const j = getJob(ref.frameJobId!);
          const f = j && jobFilePath(j);
          return f && fs.existsSync(f) ? f : null;
        },
      });
    return out;
  }
  const dir = (l: NonNullable<ShortShot["layout"]>) => Math.atan2(l.lookAt[1] - l.camPos[1], l.lookAt[0] - l.camPos[0]);
  const turned = (x: ShortShot) => !!(s.layout && x.layout) && Math.abs(((dir(s.layout!) - dir(x.layout!) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) > Math.PI / 3;
  const comp = s.compFile ? path.join(videoDir(v.projectId, v.id), s.compFile) : null;
  if (comp) {
    out.push({
      text: "is a 3D blocking render of this exact shot: match its camera angle, lens, framing and the product's position, size and orientation exactly; furniture stays put. Turn the untextured shapes into the real place described; the simple shapes are only stand-ins (a green ball on a trunk is an ordinary leafy tree, a box is a house or furniture): draw them as natural real objects, never copy their geometric shapes; plain mannequins or a capsule only mark where the people are: draw real people in ordinary opaque fabric clothes, never see-through, plastic or glossy; fill empty sky or flat ground from the location text.",
      file: async () => (fs.existsSync(comp) ? comp : null),
    });
    // 照片模型也发同角度灰模：车头、车把、座椅朝哪边靠它；零件样子只照实物照
    // 同角度产品图没存上：不拦出图，少发这一张（还有 3D 构图和实物照）
    if (modelPrecision(modelFor(v.projectId, v.colorId)) !== "none" && fs.existsSync(angleRefPath(v, s) ?? ""))
      out.push({
        text:
          modelFor(v.projectId, v.colorId)?.source === "fal"
            ? "is a rough gray 3D model of the product from this shot's camera angle: use it ONLY for where it stands, its size, which side faces the camera and how the handlebar sits from this angle (where the stem meets the crossbar, the crossbar's angle), never mirrored or turned; its other shapes are rough: never copy its seat, backrest, baskets, wheels or pedals; parts come from the real photos"
            : "is the exact factory 3D model of the product rendered from exactly this shot's camera angle: the product must have exactly this shape (every part, bend, hole, proportion and position as here) and face exactly this way, never mirrored or turned; where it is gray or plain, colors, materials and logo come from the real photos",
        file: () => angleRef(v, s),
      });
    const ph = sameSidePhoto(v, s);
    const exact = modelPrecision(modelFor(v.projectId, v.colorId)) === "exact";
    if (ph)
      out.push({
        text: exact
          ? `is a real photo of the product: copy its colors, materials, logo and stickers; its shape matches the exact 3D render above. ${NO_EXTRA} ${ph.note}`
          : `is a real photo of the product: draw every part exactly like it. ${NO_EXTRA} ${ph.note} The gray 3D product in Image 1 is only a rough model: take its place, size and which way its front, handlebar and seat face from it, but never copy its part shapes`,
        src: ph.file,
        file: async () => ph.file,
      });
    // 照片模型：再发两张细节实物照，盯住最容易画错的立管弯和靠背孔
    if (!exact) {
      const photos = listAssets(v.projectId).filter((a) => a.kind === "product_photo" && fs.existsSync(assetPath(a)));
      const pv = s.layout?.bike ? productView(s.layout) : null;
      const side = sidePhotos(v.projectId).find((a) => /side|侧/i.test(a.angle) && (!pv || photoUsable(pv, a.angle)));
      const seat = photos.find((a) => /seat|座/i.test(a.angle));
      // 已发了这一面的照片：不再多发翻转图（翻转图上的字是反的，发两张出图就照抄成镜像字标）
      const sideOk = !!side && side.file !== ph?.file && !(side.mirrored && ph);
      if (side && sideOk) out.push({ text: "is a real side photo: copy every part exactly, including how the handlebar stem bends. Parts only: which way the product faces comes only from Image 1" + (side.mirrored ? ` ${MIRROR_TXT}` : ""), src: side.file, file: async () => side.file });
      if (seat) out.push({ text: "is a real seat close-up: copy the seat's width and the backrest's shape, height and hole; never a narrow tall loop", src: assetPath(seat), file: async () => assetPath(seat) });
      // 发了翻转图：字标特写编上号，写明字必须照它正着写
      const logo = photos.find((a) => /logo|字标/i.test(a.angle));
      if (logo && (ph?.mirrored || (sideOk && side?.mirrored))) out.push({ text: LOGO_TXT, src: assetPath(logo), file: async () => assetPath(logo) });
    }
  }
  const me = shotScene(v, s);
  const i = v.shots.indexOf(s);
  const done = v.shots.slice(0, Math.max(0, i)).filter((x) => x.stage === "accepted" && x.videoJobId);
  // 开头接的是正文：按正文顺序找参考（离开头最近的正文镜头优先）；正文镜头找前面最近的
  const cands = s.hook ? v.shots.filter((x) => !x.hook && x.stage === "accepted" && x.videoJobId) : [...done].reverse();
  const sceneId = (x: ShortShot) => (x.scene ?? (me ? legacyShotScene([me.sc], v.room) : null))?.id;
  const place = cands.find((x) => me && sceneId(x) === me.sc.id && (shotScene(v, x)?.sh.theme ?? "") === me.sh.theme);
  const people = cands.find((x) => famOf(x, v) === famOf(s, v));
  // 定好的场地照片：前面没有同一场地的镜头，或者那一镜朝另一边拍（背景对不上），都发它管背景
  const refV = me ? sceneRefVersion(me.sc, me.ver) : null;
  // 场地照文件不在（别的视频出的、被清掉了）：不发这张，背景照文字写，不拦出图
  const sceneFile = () => {
    const j = refV?.refJobId ? getJob(refV.refJobId) : null;
    const f = j && jobFilePath(j);
    return f && fs.existsSync(f) ? f : null;
  };
  const sceneRef = () => {
    const f = sceneFile();
    if (!refV || !f) return;
    out.push({ text: sceneRefText(refV.refCam, s.layout), file: async () => f });
  };
  // 镜头朝另一边拍、每个人都有带衣服的定妆照：上一镜画面不发（出图会照抄它的远近、眼神和车头朝向）
  const covered = castCovered(v, s);
  if (place && people && place === people && !keepPrevFrame(turned(place), covered)) sceneRef();
  else if (place && people && place === people) {
    if (turned(place)) sceneRef();
    out.push({
      text: `is the last frame of ${place === done[done.length - 1] ? "the previous shot" : "an earlier shot"} in this video: keep only how its people look (faces, hair, wardrobe), ${turned(place) ? "decor style and light; this camera faces another way, so the background follows Image 1 and the location text" : "home, decor and light"}. Ignore its product (it may be drawn wrong): draw the product only from the real photos. Do not copy its framing: who is in frame, where they stand, the camera angle and distance, product size and the way the product faces all follow Image 1 and the shot text. Anyone in that frame who is not in Image 1 stays out of this picture. A new moment, not a copy.`,
      file: () => stillOf(v, place),
    });
  } else {
    if (place)
      out.push({
        text: `is a frame from an earlier shot in this same location. Use it only for the place: same architecture, furniture, decor and lighting.${turned(place) ? " This shot's camera faces a different direction: ignore that frame's background and follow Image 1 and the location text for what is behind the people." : ""} ${famOf(place, v) !== famOf(s, v) ? "Ignore the people in it: this shot shows a different family with different people." : "Ignore the people's poses."}`,
        file: () => stillOf(v, place),
      });
    if (!place || turned(place)) sceneRef();
    if (people && keepPrevFrame(true, covered))
      out.push({
        text: "is a frame from an earlier shot with the same family in a different place. Use it only for the people: same faces, age, hair and wardrobe. Ignore the product in that frame (it may be drawn wrong): draw it only from the real product photos. Ignore its room and background: this shot is in a different location.",
        file: () => stillOf(v, people),
      });
  }
  return [...out, ...castPortraits(v, s)];
}

/** 家庭库采用的定妆照：认脸；这个节日自己那张连衣服一起认 */
function portraitRef(v: ShortVideo, s: ShortShot, memberId: string, who: string): RefPart | null {
  const fam = castOf(v.families, famOf(s, v));
  const m = fam?.members.find((x) => x.id === memberId);
  const hit = m ? portraitFor(m, videoTheme(v).theme) : null;
  if (!fam || !hit) return null;
  const f = portraitPath(fam.id, hit.p);
  if (!fs.existsSync(f)) return null;
  return {
    text: `is the approved casting photo of ${who}: the same face, age, hair, skin tone and build.${hit.outfit ? " Same clothes too." : " Ignore its clothes: dress them as described in this prompt."} Ignore its plain gray background and standing pose.`,
    file: async () => f,
  };
}

/** 3D 里绑了成员的人偶各发一张定妆照（最多 4 张，Sunburst 一共 16 张参考图） */
function castPortraits(v: ShortVideo, s: ShortShot): RefPart[] {
  if (!s.layout) return [];
  const fam = castOf(v.families, famOf(s, v));
  return figuresOf(s.layout)
    .flatMap((f, k) => {
      const m = fam?.members.find((x) => x.id === f.memberId);
      const r = m ? portraitRef(v, s, m.id, `Person ${k + 1} (${m.name})`) : null;
      return r ? [r] : [];
    })
    .slice(0, 4);
}

const FRAME_PROMPT_LIMIT = 4900;
/** Sunburst 用：删掉或缩短别处已经写过的句子（意思不变） */
const SUNBURST_SQUEEZE: [RegExp, string][] = [
  [/Show only the featured product, props explicitly required by this shot, and approved set dressing\. Do not invent extra objects, gifts, boxes or accessories, or copy them from unrelated references\. A theme, style or reference image is not permission to add a prop\./, "Show only this product, scripted props and approved set dressing. Never invent objects, gifts, boxes or accessories, or add props from themes, styles or reference images."],
  [/Product color variant (.+?): the product reference photos show this exact color version; match every colored part, finish and sticker to them, not to any other color\./, "Color variant $1: match each color, finish and sticker to its reference photos, not to other variants."],
  [/is the exact factory 3D model of the product rendered from exactly this shot's camera angle: the product must have exactly this shape \(every part, bend, hole, proportion and position as here\) and face exactly this way, never mirrored or turned; where it is gray or plain, colors, materials and logo come from the real photos/, "is the factory model from this camera: match all parts, bends, holes, proportions and facing exactly; never mirror or turn it. Use photos for color, material and logo"],
  [/is a real photo of the product: copy its colors, materials, logo and stickers; its shape matches the exact 3D render above\./, "is a real product photo: match colors, materials, logo and stickers; use the factory render for shape."],
  [/is the approved (?:empty photo of this location from another direction: copy only its architecture, materials, colors and light|reference photo of this location with nobody in it, taken from a different direction than this shot: copy only its architecture, materials, colors and lighting)\. Never copy its viewpoint or its left-right arrangement: where the house, garage, driveway, lawn and trees sit on the left or right comes only from Image 1\. Never mirror Image 1 to match this photo\./, "is the empty location from another angle. Match architecture, materials, colors and light only. Follow Image 1 for the viewpoint and left/right layout; never mirror it."],
  [/the same face, age, hair, skin tone and build\. Ignore its clothes: dress them as described in this prompt\. Ignore its plain gray background and standing pose\./g, "match face, age, hair, skin tone and build. Use prompted clothes; ignore the photo's background and pose."],
  [/is another real product photo \(([^)]*)\), taken from a different angle than this shot: copy part shapes, colors and logo only, never which way it faces/g, "is a product photo ($1): match shape, color and logo only, not facing"],
  [/ This photo shows the product's ([^:]*): copy only its parts, colors and logo, never which way it faces\./, " It shows the $1: parts only, never its facing."],
  [/is a real close-up of the product \([^)]*\): /, "is a real close-up of the product: "],
  [new RegExp(NO_EXTRA.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "Add nothing not in its real photos (no extra push handle, badges, emblems, reflectors, lights, stickers or text); plain surfaces stay plain."],
  [/ \(where the stem meets the crossbar, the crossbar's angle\)/, ""],
  [
    / Ignore its product \(it may be drawn wrong\): draw the product only from the real photos\. Do not copy its framing: who is in frame, where they stand, the camera angle and distance, product size and the way the product faces all follow Image 1 and the shot text\. Anyone in that frame who is not in Image 1 stays out of this picture\./,
    " Everything else (product, framing, camera, who is in frame) comes only from Image 1 and the real photos.",
  ],
  [/ The gray 3D product in Image 1 is only a rough model: take its place, size and which way its front, handlebar and seat face from it, but never copy its part shapes/, ""],
  [/ In this shot the product is [^.]*\./, ""],
  [/Handlebar points straight ahead, square to the front wheel, not turned: its crossbar is parallel to the rear axle and the stem meets it at its middle\./, "Handlebar straight, not turned: crossbar parallel to the rear axle, stem joining it at its middle."],
  [/posed exactly like this person's mannequin in the 3D blocking render, /g, ""],
  [/; arms and legs exactly as posed in the 3D blocking\./g, "; match 3D limbs."],
  [/beside it, not sitting on, riding or straddling it \(not between their legs\)/g, "beside it, not sitting on, riding or straddling it"],
  [/the simple shapes are only stand-ins \([^)]*\): draw them as natural real objects, never copy their geometric shapes;/, "the simple shapes stand in for real trees, houses and furniture: draw real ones;"],
  [/^People \(the same real people in every shot of this family; match their age, height, hair and clothes; /, "People ("],
  [/, wearing [^.]*\./g, "."],
  [/ — use the product reference photos for its parts \(which way it faces comes only from the 3D blocking\): keep exact geometry, proportions, colors, materials and logo placement; do not redesign, recolor or add parts\./, ": parts, proportions, colors and logo exactly as in the real photos; which way it faces comes only from the 3D blocking."],
  // 场地照片、车把特写、字标图的说明各缩成一句：意思不变，Sunburst 字数才放得下场地照片这一张
  [/is the approved reference photo of this location with nobody in it, taken from about this shot's direction: [^]*?which parts show depends on the camera in Image 1\./, "is the approved empty photo of this location from about this direction: match its architecture, materials, colors and light; what shows depends on Image 1's camera."],
  [/is the approved reference photo of this location with nobody in it, taken from a different direction than this shot: copy only its architecture, materials, colors and lighting\./, "is the approved empty photo of this location from another direction: copy only its architecture, materials, colors and light."],
  [/is a close-up of the T-shaped handlebar cut from a real photo taken from straight (behind|in front of) the product: the stem meets the crossbar exactly at its middle, both halves the same length\. Copy only this handlebar shape; which way it points comes from the 3D blocking/, "is a real close-up of the T-shaped handlebar from straight $1: the stem meets the crossbar at its middle. Copy only its shape; its direction comes from the 3D blocking"],
  [/is the brand logo artwork: the lettering on the product reads exactly like this, never mirrored/, "is the brand logo artwork, never mirrored"],
  [/, no catalog styling, no perfect symmetry\./, ", no perfect symmetry."],
  [/Photorealistic, not staged, no cinematic grading\./, "Photorealistic, no cinematic grading."],
  [new RegExp("^Pedals: " + PEDAL_RULE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\."), "Pedals: exactly two, at opposite ends of the crank, 180° apart."],
];

/** 产品的车把 / 座椅接触点：模型页保存的为准；没保存时和 3D 页一样先用 KB002 的（3D 页会按模型尺寸估，服务器这边拿不到尺寸） */
/** 工厂精确模型按本镜机位的截图：首帧检查拿它比形状（照片建模的近似模型不算） */
/** 近似模型：同角度灰模只给检查看车把怎么摆（立管接在横杆哪、横杆朝向） */
async function grayRenderFor(v: ShortVideo, s: ShortShot): Promise<Buffer | undefined> {
  const p = modelPrecision(modelFor(v.projectId, v.colorId));
  if (p === "none" || p === "exact") return undefined;
  const f = await angleRef(v, s);
  return f ? fs.readFileSync(f) : undefined;
}

async function cadRenderFor(v: ShortVideo, s: ShortShot): Promise<Buffer | undefined> {
  if (modelPrecision(modelFor(v.projectId, v.colorId)) !== "exact") return undefined;
  const f = await angleRef(v, s);
  return f ? fs.readFileSync(f) : undefined;
}

/** 首帧出图后自动看图：对照提示词和 3D；没 Key 或出错只记下来，不拦生成 */
/** 首帧检查用的实物照：同角度那张放第一，再按角度补 45°、侧面、座椅和前轮特写，每张标明角度 */
async function checkRefs(v: ShortVideo, s: ShortShot): Promise<{ productRefs: Buffer[]; refNotes: string[] }> {
  const photos = listAssets(v.projectId).filter((a) => (a.kind === "product_photo" || a.kind === "white_photo") && a.angle && fs.existsSync(assetPath(a)));
  const pick = (re: RegExp) => photos.find((a) => re.test(a.angle));
  const same = sameSidePhoto(v, s);
  const named: [string | null | undefined, string][] = [
    [same?.file, "closest view to the still (check parts, not which way it faces)"],
    [s.layout?.bike ? readyHandlebar(v.projectId)?.file : null, "handlebar close-up from straight behind or in front: the stem meets the crossbar at its middle, both halves the same length"],
    [pick(/45|hero|前/i) && assetPath(pick(/45|hero|前/i)!), "front three-quarter view"],
    [pick(/side|侧/i) && assetPath(pick(/side|侧/i)!), "side view"],
    [pick(/seat|座/i) && assetPath(pick(/seat|座/i)!), "seat close-up"],
    [pick(/wheel|轮/i) && assetPath(pick(/wheel|轮/i)!), "front wheel, pedals and cranks close-up"],
  ];
  const seen = new Set<string>();
  const list = named.filter((x): x is [string, string] => !!x[0] && !seen.has(x[0]) && !!seen.add(x[0]));
  const refs = list.length ? list : (await productRefFiles(v.projectId, v.colorId)).filter((f) => !/svg/.test(f.mime)).slice(0, 3).map((f): [string, string] => [f.file, ""]);
  const top = refs.slice(0, 5);
  return { productRefs: top.map(([f]) => fs.readFileSync(f)), refNotes: top.map(([, n]) => n) };
}

/** 自动检查花的钱（K3 看图）记进费用账本 */
async function withCheckLedger(videoId: string, shotId: string, label: string, fn: () => Promise<void>) {
  const { usd } = await withVisionSpend(fn);
  const v = getShortVideo(videoId);
  if (!v || usd <= 0) return;
  addLedgerEntry({ projectId: v.projectId, videoId, shotId, shotCode: `${v.title} / ${v.shots.findIndex((x) => x.id === shotId) + 1}`, kind: "check", model: "kimi-k3.1-pro", usd: Math.round(usd * 10000) / 10000, note: `短视频 · ${label}（K3 看图）` });
}

const runFrameCheck = (videoId: string, shotId: string, jobId: string, bytes: Buffer) =>
  withCheckLedger(videoId, shotId, "首帧检查", () => frameCheck(videoId, shotId, jobId, bytes));

const runVideoCheck = (videoId: string, shotId: string, jobId: string, bytes: Buffer) =>
  withCheckLedger(videoId, shotId, "视频检查", () => videoCheck(videoId, shotId, jobId, bytes));

/** T 形车把：看图 AI 标出握把和立管接头，平台按 3D 算立管该接在横杆哪一点，偏太多判错（看两遍取平均） */
async function barCheck(v: ShortVideo, s: ShortShot, img: Buffer): Promise<{ issue: string | null; handIssue: string | null; expected: number; seen: number; points: [number, number][][]; hands?: { inner: [number, number][]; fists: ([number, number] | null)[] }[] } | null> {
  if (!s.layout?.bike || s.hook?.scene === "car" || !hasTBar(v.projectId)) return null;
  const want = handlebarOnScreen(s.layout, rigOf(v));
  const inFrame = (p: [number, number]) => p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1;
  if (!want || !inFrame(want.a) || !inFrame(want.b)) return null;
  const { width = 9, height = 16 } = await sharp(img).metadata();
  const name = getProduct(v.projectId)?.name ?? "";
  const layout = s.layout;
  // 3D 里放在握把上的手数：标握把时顺便标拳头，平台量手是不是握在握把上（同一次调用，不多花钱）
  const need = Math.min(2, (layout.figures ?? []).reduce((n, f) => n + handContacts(f, layout, rigOf(v)).filter((x) => x === "grip").length, 0));
  const seen = (await Promise.all([locateHandlebar(img, name, need > 0), locateHandlebar(img, name, need > 0)])).filter((x) => x !== null);
  if (!seen.length) return null;
  const got = seen.reduce((n, p) => n + jointAlong(p.a, p.b, p.joint, width / height), 0) / seen.length;
  const expected = jointAlong(want.a, want.b, want.mid, s.layout.aspect || 9 / 16);
  const r2 = (n: number) => Math.round(n * 1000) / 1000;
  const marked = seen.filter((p) => p.inner && p.fists);
  // 每遍都量出同一个握把空着才报，少误报
  const held = marked.map((p) => gripsHeld(p.a, p.b, p.inner!, p.fists!, width / height));
  const hi = held.length ? handIssue(need, [held.some((h) => h[0]), held.some((h) => h[1])]) : null;
  return {
    issue: handlebarIssue(expected, got),
    handIssue: hi,
    expected: r2(expected),
    seen: r2(got),
    points: seen.map((p) => [p.a, p.b, p.joint]),
    ...(marked.length ? { hands: marked.map((p) => ({ inner: p.inner!, fists: p.fists! })) } : {}),
  };
}

/** 真实感对照图：设置 realism_ref 指定的一张已采用首帧（像 KB002 那种随手拍）；没设就不比 */
function realismRefBytes(): Buffer | undefined {
  const id = realismRefJob();
  const j = id ? getJob(id) : null;
  const f = j && jobFilePath(j);
  return f && fs.existsSync(f) ? fs.readFileSync(f) : undefined;
}

async function frameCheck(videoId: string, shotId: string, jobId: string, bytes: Buffer) {
  const at = new Date().toISOString();
  const v0 = getShortVideo(videoId);
  const s0 = v0?.shots.find((x) => x.id === shotId);
  if (!v0 || !s0) return;
  let res: NonNullable<ShortShot["frameCheck"]>;
  let bar: Awaited<ReturnType<typeof barCheck>> = null;
  if (!visionReady()) res = { jobId, pass: false, failed: true, issues: ["没做：设置里还没填 Gemini 或 Kimi Key"], at };
  else
    try {
      const th = shotOccasion(v0, s0);
      const r = await reviewShortFrame({
        image: bytes,
        productName: getProduct(v0.projectId)?.name ?? "",
        productFacts: productText(v0.projectId, true),
        framePrompt: s0.framePrompt,
        description: s0.description,
        setDressing: shotSetDressing(v0, s0),
        closeUp: /特写|近景|close/i.test(s0.camera),
        skipPresentation: !showsProduct(s0),
        facts3d: s0.layout ? [layoutText(s0.layout), blockingText(s0.layout, rigOf(v0), true)].join("\n") : "没有 3D 摆位",
        holiday: th.theme,
        occasionText: th.themeText,
        noBox: Boolean(s0.hook && s0.hook.entry !== "unbox"),
        selfie: s0.hook?.selfie,
        car: s0.hook?.scene === "car" ? { person: carPersonText(v0, s0) } : undefined,
        ...(await checkRefs(v0, s0)),
        cadRender: await cadRenderFor(v0, s0),
        grayRender: await grayRenderFor(v0, s0),
        realismRef: realismRefBytes(),
        stageSamples: s0.layout && !s0.hook?.selfie && s0.hook?.scene !== "car"
          ? stageSamples(s0.layout, noviceStageConfig(v0), [0], s0.genSeconds, fullProductShot(s0))
          : undefined,
      });
      bar = await barCheck(v0, s0, bytes).catch(() => null);
      if (bar && !bar.issue && Number.isFinite(bar.seen)) {
        const n = r.issues.length;
        r.issues = dropBarClaims(r.issues);
        r.product = r.product && dropBarClaims(r.product);
        if (n && !r.issues.length) r.pass = true;
      }
      if (bar?.issue) {
        r.issues.push(bar.issue);
        r.product = [...(r.product ?? []), bar.issue];
        r.pass = false;
      }
      if (bar?.handIssue) {
        r.issues.push(bar.handIssue);
        r.pass = false;
      }
      // 说没过却一条问题都没列：当成“没检查成”，让用户自己看，不显示“发现 0 个问题”
      res = !r.pass && !r.issues.length ? { jobId, pass: false, failed: true, issues: ["没检查成：检查结果说不过关，但没列出问题，请自己对照产品照看一遍"], at } : { jobId, pass: r.pass, issues: r.issues, product: r.product, at };
    } catch (e) {
      res = { jobId, pass: false, failed: true, issues: [`没做成：${e instanceof Error ? e.message : "未知错误"}`], at };
    }
  const v = getShortVideo(videoId);
  const s = v?.shots.find((x) => x.id === shotId);
  if (!v || !s || s.frameJobId !== jobId) return;
  if (bar && !res.failed) res.bar = { expected: bar.expected, seen: bar.seen, points: bar.points, ...(bar.hands ? { hands: bar.hands } : {}) };
  s.frameCheck = res;
  saveShortVideo(v);
}

/** 检查规则更新后：用最新的看图检查重查这一镜现在的首帧（只看图，不重新出图） */
/** Logo 锁定（服务器后台，免费）：视频里 Logo 字母变了，就把首帧里正确的 Logo 跟踪贴回每一帧 */
async function runLogoLock(videoId: string, shotId: string, jobId: string) {
  const v0 = getShortVideo(videoId);
  const s0 = v0?.shots.find((x) => x.id === shotId);
  if (!v0 || !s0 || s0.hook?.scene === "car") return;
  const vj = getJob(jobId);
  const fj = s0.frameJobId ? getJob(s0.frameJobId) : null;
  const video = vj && jobFilePath(vj);
  const frame = fj && jobFilePath(fj);
  if (!video || !frame || !fs.existsSync(video) || !fs.existsSync(frame)) return;
  const brand = listAssets(v0.projectId).find((a) => a.kind === "logo" && a.mime !== "image/svg+xml" && fs.existsSync(assetPath(a)));
  const file = `logo-${jobId}.mp4`;
  const r = brand ? await logoLock(video, frame, assetPath(brand), path.join(videoDir(v0.projectId, v0.id), file)) : { status: "no-brand-logo" as const };
  const v = getShortVideo(videoId);
  const s = v?.shots.find((x) => x.id === shotId);
  if (!v || !s || s.videoJobId !== jobId) return;
  s.logoLock = { jobId, status: r.status, at: new Date().toISOString(), ...(r.status === "locked" ? { file } : {}), ...("box" in r && r.box ? { box: r.box } : {}), ...("error" in r && r.error ? { note: r.error } : {}) };
  const fix = r.status === "locked" && s.videoCheck?.jobId === jobId && !s.videoCheck.failed ? afterLogoLock(s.videoCheck, { ...s, hookCut: s.hook?.cut }) : null;
  if (fix) Object.assign(s, { videoCheck: fix.check, trimStart: fix.trimStart, useSeconds: fix.useSeconds });
  saveShortVideo(v);
  if (r.status === "locked") await auditStage(v, s, "自动锁定 Logo", "视频里 Logo 字母变了，已换回首帧里的 Logo");
}

/** 这个功能上线前出的视频：手动补做一次 */
export async function logoLockAction(videoId: string, shotId: string): Promise<Result<StudioState>> {
  try {
    const s = load(videoId).shots.find((x) => x.id === shotId);
    if (!s?.videoJobId) throw new Error("这一镜还没有视频");
    await runLogoLock(videoId, shotId, s.videoJobId);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

/** Logo 片尾（免费，平台合成）：on = 改成片尾并直接采用；off = 改回 AI 镜头，从头做 */
export async function setEndCardAction(videoId: string, shotId: string, on: boolean): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    if (!s || s.hook) throw new Error("开头不能做成 Logo 片尾");
    if (on) {
      s.endCard = true;
      s.stage = "accepted";
      s.trimStart = 0;
      s.useSeconds = Math.min(3, Math.max(1.5, s.useSeconds || 2));
      await endCardStill(v).catch((e: unknown) => {
        console.error("[endcard]", e);
        const m = e instanceof Error ? e.message : "";
        throw new Error(m.startsWith("还没有品牌 Logo") ? m : "片尾没合成出来（免费，没花钱）：再点一次；还不行请看「操作日志」");
      });
    } else {
      s.endCard = false;
      s.stage = "draft";
    }
    saveShortVideo(v);
    await auditStage(v, s, on ? "改成 Logo 片尾" : "改回 AI 镜头", on ? "白底 + 品牌 Logo + 字幕，平台合成，免费" : "");
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

/** 管理员觉得锁定版不自然：改回原版（或再改回锁定版），记操作日志 */
export async function setLogoLockOffAction(videoId: string, shotId: string, off: boolean): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    if (!s?.logoLock || s.logoLock.status !== "locked" || s.logoLock.jobId !== s.videoJobId) throw new Error("这一镜没有锁定版");
    s.logoLock.off = off;
    saveShortVideo(v);
    await auditStage(v, s, off ? "改用原版（不锁 Logo）" : "改回 Logo 锁定版", "");
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

export async function recheckFrameAction(videoId: string, shotId: string): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    if (!s) throw new Error("镜头不存在");
    const job = s.frameJobId ? getJob(s.frameJobId) : null;
    const file = job ? jobFilePath(job) : null;
    if (!job || !file || !fs.existsSync(file)) throw new Error("这一镜还没有首帧");
    await runFrameCheck(v.id, s.id, job.id, fs.readFileSync(file));
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

export async function recheckVideoAction(videoId: string, shotId: string): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    if (!s) throw new Error("镜头不存在");
    const job = s.videoJobId ? getJob(s.videoJobId) : null;
    const file = job ? jobFilePath(job) : null;
    if (!job || !file || !fs.existsSync(file)) throw new Error("这一镜还没有视频");
    await runVideoCheck(v.id, s.id, job.id, fs.readFileSync(file));
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

const execFileP = promisify(execFile);

/** 视频出来后自动看：每 0.5 秒截一帧，对照产品照查变形；没 Key 或出错只记下来，让用户自己看 */
async function videoCheck(videoId: string, shotId: string, jobId: string, bytes: Buffer) {
  const at = new Date().toISOString();
  const v0 = getShortVideo(videoId);
  const s0 = v0?.shots.find((x) => x.id === shotId);
  if (!v0 || !s0) return;
  let res: NonNullable<ShortShot["videoCheck"]>;
  if (!visionReady()) res = { jobId, pass: false, failed: true, issues: ["没做：设置里还没填 Gemini 或 Kimi Key，请自己逐秒看一遍"], at };
  else {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vcheck-"));
    try {
      if (!ffmpegPath) throw new Error("找不到 ffmpeg");
      const src = path.join(dir, "v.mp4");
      fs.writeFileSync(src, bytes);
      await execFileP(ffmpegPath, ["-v", "error", "-i", src, "-vf", "fps=2,scale=768:-2", "-q:v", "4", path.join(dir, "f%02d.jpg")]);
      const frames = fs.readdirSync(dir).filter((f) => f.endsWith(".jpg")).sort().slice(0, 16).map((f, i) => ({ t: i * 0.5, img: fs.readFileSync(path.join(dir, f)) }));
      if (!frames.length) throw new Error("视频截不出画面");
      const car = s0.hook?.scene === "car";
      const ref = car ? undefined : (await productRefFiles(v0.projectId, v0.colorId))[0];
      const job = getJob(jobId);
      const referencePath = job?.model === REFERENCE_VIDEO_MODEL ? currentCameraExport(v0, s0)?.cameraPath : undefined;
      const layout = referencePath && s0.layout ? { ...s0.layout, cameraPath: referencePath } : s0.layout;
      const move = layout?.move;
      const hasMove = layout?.cameraPath ? cameraPathMotion(layout.cameraPath).length > 0 : move && move.amount > 0 && move.kind !== "static" && move.kind !== "handheld";
      const cameraMove = !s0.hook?.selfie && hasMove ? moveText(layout) : undefined;
      const th = shotOccasion(v0, s0);
      const samples = layout && !car && !s0.hook?.selfie
        ? stageSamples(layout, noviceStageConfig(v0), frames.map((f) => f.t), job?.seconds || s0.genSeconds, fullProductShot(s0))
        : undefined;
      const r = await reviewShortVideo({ frames, productRef: ref ? fs.readFileSync(ref.file) : null, productName: getProduct(v0.projectId)?.name ?? "", productFacts: productText(v0.projectId, true), productAbsent: car, closeUp: !fullProductShot(s0), skipPresentation: !showsProduct(s0), hasPeople: shotHasPeople(s0), setDressing: shotSetDressing(v0, s0), holiday: th.theme, occasionText: th.themeText, directAddress: s0.hook?.selfie, cameraMove, stageSamples: samples, physics: getProduct(v0.projectId)?.bible.find((f) => f.key === "physics")?.value ?? "", shotText: [s0.description, s0.framePrompt, withoutFilmerGestures(s0.motionPrompt), ...(s0.layout ? figuresOf(s0.layout).map((figure) => figure.action) : [])].filter(Boolean).join(" ") });
      const back = car ? null : await checkMoveDirection(frames).catch(() => null);
      if (back) Object.assign(r, { pass: false, issues: [...r.issues, back] });
      res = !r.pass && !r.issues.length ? { jobId, pass: false, failed: true, issues: ["没检查成：检查结果说不过关，但没列出问题，请自己逐秒看一遍"], at } : { jobId, pass: r.pass, issues: r.issues, at, ...(r.slow ? { slow: r.slow } : {}) };
    } catch (e) {
      res = { jobId, pass: false, failed: true, issues: [`没做成：${e instanceof Error ? e.message : "未知错误"}，请自己逐秒看一遍`], at };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  const v = getShortVideo(videoId);
  const s = v?.shots.find((x) => x.id === shotId);
  if (!v || !s || s.videoJobId !== jobId) return;
  if (!res.failed && !res.pass) {
    const a = trimAdvice(res.issues, { ...s, hookCut: s.hook?.cut });
    if (a.cut.length) {
      res = { ...res, pass: !a.keep.length, issues: a.keep, cut: a.cut, note: a.note, before: { useSeconds: s.useSeconds, trimStart: s.trimStart } };
      s.trimStart = a.trimStart;
      s.useSeconds = a.useSeconds;
    } else if (a.note) res = { ...res, note: a.note };
  }
  s.videoCheck = res;
  saveShortVideo(v);
}


function selfieFrameText(presenter: string): string {
  return `${DIRECT_ADDRESS_RULE} ${presenter || "The presenter"} looks into the lens, about to speak. Keep the product and everyone else visible. ${OFF_CAMERA_RULE}`;
}

/** 自拍的人：镜头指定的拿手机的人 → AI 放进画面的大人 → 家里第一个大人 */
/** 自拍的人：视频设定里「拿手机的人」，没设就用家里第一个大人（写剧本和摆 3D 用同一个） */
function selfieMember(members: FamilyMember[], filmer?: string): FamilyMember | undefined {
  // 规则：只有一个大人出镜时首选妈妈，没有妈妈才用拿手机的人 / 第一个大人
  return members.find((x) => x.role === "mom") ?? members.find((x) => x.id === filmer) ?? members.find((x) => memberKind(x) === "adult");
}

/** 自拍的人在提示词里怎么称呼：按 3D 里「自拍」人偶绑定的家庭成员，没有再用拿手机的人 */
function selfieWho(v: ShortVideo, s: ShortShot): string {
  const id = s.layout?.figures?.find((f) => f.id === "self")?.memberId ?? selfieId(v, s);
  const m = id ? castOf(v.families, s.family ?? 1)?.members.find((x) => x.id === id) : undefined;
  return m ? `${m.name} (the ${m.role === "other" ? "adult" : m.role})` : filmerText(v, s);
}

/** 出镜的人：Hook 面板里选的 → 妈妈 → 视频设定里拿手机的人 → 家里第一个大人 */
function selfieId(v: ShortVideo, s: ShortShot): string | undefined {
  const members = castOf(v.families, s.family ?? 1)?.members ?? [];
  return (members.find((x) => x.id === s.hook?.who) ?? selfieMember(members, filmerId(v, s, members)))?.id;
}

/** 出镜的人的家庭资料（名字、年龄、发型、衣服），出图和看图检查用同一句 */
function carPersonText(v: ShortVideo, s: ShortShot): string {
  const fam = castOf(v.families, famOf(s, v));
  const m = fam?.members.find((x) => x.id === selfieId(v, s));
  // 家庭的族裔写在家庭资料里，不写的话出图模型会随便挑
  return fam && m ? `${memberText(m, videoTheme(v).theme)}, from ${fam.about.en.replace(/\s+(in|with)\b.*$/, "")}` : selfieWho(v, s);
}

/** 车里自拍第一段：只有出镜的人坐在停着的车里说话，产品不入镜（不发产品图，补充文字里提到产品的句子删掉） */
function carFramePrompt(v: ShortVideo, s: ShortShot): string {
  const name = getProduct(v.projectId)?.name ?? "";
  const bad = new RegExp(`\\b(tricycles?|trikes?|bikes?|strollers?|ride-on|products?|toys?)\\b${name ? `|${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}` : ""}`, "i");
  const notes = cleanShotNotes(withoutFilmerGestures(s.framePrompt.trim().replace(/^English:\s*/i, "")), { wardrobe: true, selfie: true })
    .text.split(/(?<=[.!?;,])\s+/)
    // 脸在左边还是右边由程序定（画面中间），AI 写的左右删掉
    .filter((x) => x && !bad.test(x) && !/\b(left|right)\b/i.test(x))
    .join(" ")
    .replace(/,\s*$/, "");
  return [
    SELFIE_STYLE,
    allowedPropPrompt(shotSetDressing(v, s)),
    ...refPlan(v, s).map((r, k) => `Image ${k + 1} ${r.text}`),
    `${selfieWho(v, s)} sits belted in the driver's seat of a parked car. Face and shoulders fill the middle of the frame, looking into the lens, about to speak. Behind them: the headrest, side window and roof, soft daylight. The phone is not visible.`,
    `This person is ${carPersonText(v, s)}. ${DIRECT_ADDRESS_RULE} ${OFF_CAMERA_RULE}`,
    notes ? `Shot notes (expression, light and mood only): ${notes}` : "",
    `Nobody else in the car. No ${name || "product"}, no tricycle, bike, stroller or ride-on toy anywhere in the image: the product only appears after the cut.`,
    "No text, captions, watermarks or UI overlays in the image.",
  ]
    .filter(Boolean)
    .join("\n");
}

function selfieMe(v: ShortVideo, s: ShortShot, crew: HookPerson[]): HookPerson {
  const members = castOf(v.families, s.family ?? 1)?.members ?? [];
  const fid = filmerId(v, s, members);
  void crew;
  const m = members.find((x) => x.id === s.hook?.who) ?? selfieMember(members, fid);
  return {
    kind: m ? memberKind(m) : "adult",
    pose: "stand",
    ...(m ? { memberId: m.id, h: m.heightCm / 100 } : {}),
    action: "对着架好的手机说话，手和胳膊不入镜",
    actionEn: "speaking to a mounted phone, hands and arms out of shot",
  };
}

function openingBlocking(v: ShortVideo, s: ShortShot) {
  if (!s.layout || s.hook?.scene === "car") return "";
  const members = castOf(v.families, famOf(s, v))?.members ?? [];
  return blockingText(s.layout, rigOf(v), true, (id) => members.find((m) => m.id === id)?.name);
}

function framePromptOf(v: ShortVideo, s: ShortShot): string {
  const th = shotOccasion(v, s);
  const decor = occasionRule(th.theme, th.themeText);
  if (s.hook?.scene === "car") return `${carFramePrompt(v, s)}\n${SPOKEN_LANGUAGE_RULE}\n${decor}`;
  const p = getProduct(v.projectId);
  const look = findTemplate(v.templateId).look;
  const me = shotScene(v, s);
  const plan = refPlan(v, s);
  const i = v.shots.indexOf(s);
  const prior = s.hook ? v.shots.filter((x) => !x.hook) : v.shots.slice(0, Math.max(0, i));
  const otherFamily = prior.some((x) => famOf(x, v) !== famOf(s, v)) && !prior.some((x) => famOf(x, v) === famOf(s, v));
  const NOTES = "@@NOTES@@";
  const FRAME_PROMPT_MAX = frameModelOf(s).id === "sunburst" ? FRAME_PROMPT_LIMIT : Infinity;
  const squeeze = (text: string) => FRAME_PROMPT_MAX < Infinity
    ? SUNBURST_SQUEEZE.reduce((t, [r, w]) => t.replace(r, w), text).replace(/ {2,}/g, " ").trim()
    : text;
  const locationText = me ? sceneText(me.sc, me.ver, me.sh, s.layout ? itemSight(s.layout) : undefined) : "";
  const variation = me ? sceneVariation(v, s, me.sc.outdoor) : "";
  const opening = openingBlocking(v, s);
  const parts = [
    opening ? `3D BLOCKING (authoritative; actions shown at their first moment):\n${opening}` : "",
    decor,
    allowedPropPrompt(shotSetDressing(v, s)),
    SPOKEN_LANGUAGE_RULE,
    fullProductShot(s) ? PRODUCT_FRAMING_RULE : "",
    showsProduct(s) ? PRODUCT_LOGO_RULE : "",
    s.hook?.selfie ? SELFIE_STYLE : me?.sc.outdoor ? (FRAME_STYLE[look] ?? FRAME_STYLE.ugc).replace("filmed it at home: natural indoor light", "filmed it outside the house: natural outdoor daylight") : (FRAME_STYLE[look] ?? FRAME_STYLE.ugc),
    ...refLines([
      ...plan.map((r) => r.text),
      ...packOf(v, s).map(() => "is a real photo of the product packaging"),
      ...extraRefs(v, s, plan, frameModelOf(s).maxRefs - plan.length - packOf(v, s).length).map((f) => f.text),
    ]),
    // 产品朝向在开头的 3D 摆位里写了，机位这段不重复
    s.layout ? layoutText(s.layout).replace(/\s*Product orientation \([^)]*\):[^.]*\./, "") : "",
    s.layout?.bike && rigOf(v)?.footY !== undefined ? `Pedals: ${PEDAL_RULE}.` : "",
    castText(v, s),
    locationText,
    variation,
    otherFamily ? "This shot shows a different family from the earlier shots: different people and a different home; only the product is the same model." : "",
    specialText(v, s),
    s.noviceCast !== undefined || s.layout?.source === NOVICE_AUTO_STAGE || s.layout?.source.startsWith("手动调整")
      ? `Story context (3D positions, poses and cast take precedence): ${withoutFilmerGestures(s.description)}` : "",
    NOTES,
    s.hook?.selfie ? selfieFrameText(selfieWho(v, s)) : operatorPrompt(filmerText(v, s)),
    s.hook?.selfie ? "" : "Follow any scripted gaze or expression in the shot notes. Otherwise keep eyes on the product, hands or another person, not the lens.",
    s.productNote.trim()
      ? `Product: ${p?.name || "the product"} — use the product reference photos for its parts (which way it faces comes only from the 3D blocking): keep exact geometry, proportions, colors, materials and logo placement; do not redesign, recolor or add parts.${(() => { const st = (p?.bible.find((f) => f.key === "pitfalls" && !f.needsConfirmation)?.value.trim() || p?.bible.find((f) => f.key === "structure" && !f.needsConfirmation)?.value.trim() || p?.bible.find((f) => f.key === "geometry" && !f.needsConfirmation)?.value.trim())?.replace(/[（(]待确认[)）]/g, "").trim(); return st ? ` Exact structure: ${st}.` : ""; })()} Matte, even light on the product: no glare, sparkle or bright highlight spots.`
      : "",
    colorText(v),
    needsComposite(s.compositeNote) ? "Any screen, projection or printed graphic on the product is left plain/blank; it will be composited later." : "",
    findTemplate(v.templateId).needsPackaging
      ? "Any packaging must match the packaging reference photos exactly; do not invent box designs or print."
      : "The product appears fully assembled and out of any box. No cardboard boxes, shipping boxes, product packaging or unwrapping anywhere in the image.",
    "No text, captions, watermarks or UI overlays in the image.",
  ].filter(Boolean).map(squeeze);
  const lead = "Shot notes (wardrobe, expression, light and mood only; positions, actions and background come from above): ";
  // 衣服以家庭库为准、自拍画风以手机前置为准：补充文字里打架的句子直接删掉
  const notes0 = cleanShotNotes(withoutFilmerGestures(s.framePrompt.trim().replace(/^English:\s*/i, "")), {
    wardrobe: (s.layout?.figures ?? []).some((f) => f.memberId),
    // 手机随手拍的模板也不要电影画风（胶片颗粒、浅景深）
    selfie: Boolean(s.hook?.selfie) || findTemplate(v.templateId).look !== "cinematic",
  }).text;
  const notes = dropGlare(notes0);
  const build = () => {
    const rest = parts.filter((x) => x !== NOTES).join("\n").length + 1;
    const room = FRAME_PROMPT_MAX - rest - lead.length;
    const fit = notes.length <= room ? notes : room > 80 ? `${notes.slice(0, room - 1).replace(/\s+\S*$/, "")}…` : "";
    return parts.map((x) => (x === NOTES ? (fit ? lead + fit : "") : x)).filter(Boolean).join("\n");
  };
  let out = build();
  // 还超：先去掉场景随机细节，再截短场地描述；产品、人物、3D 的句子不删，新手不用自己删字
  if (out.length > FRAME_PROMPT_MAX && variation) {
    const i = parts.indexOf(squeeze(variation));
    if (i >= 0) parts.splice(i, 1);
    out = build();
  }
  if (out.length > FRAME_PROMPT_MAX && locationText) {
    const sc = squeeze(locationText);
    const i = parts.indexOf(sc);
    const keep = sc.length - (out.length - FRAME_PROMPT_MAX) - 2;
    if (i >= 0) parts[i] = keep > 120 ? `${sc.slice(0, keep).replace(/\s+\S*$/, "")}…` : `${sc.split(/(?<=\.)\s/)[0]}`;
    out = build();
  }
  // 还超：一张图用不到的「整段视频」句子删掉，最后删视线这类次要句，保证新手不会卡在字数上
  for (const cut of [/\s*They stay behind the (?:phone|camera) for the whole clip[^.]*\./, /^Follow any scripted gaze or expression.*$/]) {
    if (out.length <= FRAME_PROMPT_MAX) break;
    const k = parts.findIndex((x) => cut.test(x));
    if (k >= 0) parts[k] = parts[k].replace(cut, "").trim();
    out = build();
  }
  // 最后兜底：次要的整段依次去掉，保证不会卡在字数上
  for (const re of [/^Set dressing/, /^Location:/, /^The product appears fully assembled/]) {
    if (out.length <= FRAME_PROMPT_MAX) break;
    const k = parts.findIndex((x) => re.test(x));
    if (k >= 0) parts.splice(k, 1);
    out = build();
  }
  // 还超：去掉次要的半句（杂物举例、产品反光），场地照片已经定了房间里有什么
  for (const cut of [/ everyday clutter \([^)]*\),/, / Matte, even light on the product: [^.]*\./]) {
    if (out.length <= FRAME_PROMPT_MAX) break;
    const k = parts.findIndex((x) => cut.test(x));
    if (k >= 0) parts[k] = parts[k].replace(cut, "");
    out = build();
  }
  // 还超：产品结构从后往前一句句删，字标、立管弯这些最容易画错的句子留到最后
  const ki = parts.findIndex((x) => x.includes("Exact structure: "));
  while (ki >= 0 && out.length > FRAME_PROMPT_MAX) {
    const m = /Exact structure: ([^]*?)\. Matte/.exec(parts[ki]);
    const cl = m ? m[1].split(/[；;]/) : [];
    let d = cl.length - 1;
    while (d >= 0 && /logo|字标|标志|弯|curve/i.test(cl[d])) d--;
    if (!m || cl.length <= 1 || d < 0) break;
    cl.splice(d, 1);
    parts[ki] = parts[ki].replace(m[1], cl.join("；"));
    out = build();
  }
  // 兜底：画风、拍的人两段从最后一句往前删，保证一定能出，不让新手卡在字数上
  for (const re of [/^Vertical 9:16/, /^The person holding the phone/, /^Image 1 is a 3D blocking/]) {
    const k = parts.findIndex((x) => re.test(x));
    while (k >= 0 && out.length > FRAME_PROMPT_MAX) {
      const ss = parts[k].split(/(?<=\.)\s+/);
      if (ss.length <= 1) break;
      parts[k] = ss.slice(0, -1).join(" ");
      out = build();
    }
  }
  return out;
}

/** 拿手机的家庭成员：“Ryan, a 34-year-old man, …”（衣服跟视频节日）；没指定 = 空 */
function filmerText(v: ShortVideo, s: ShortShot): string {
  const fam = castOf(v.families, famOf(s, v));
  const id = filmerId(v, s, fam?.members);
  const m = fam?.members.find((x) => x.id === id);
  return fam && m ? memberText(m, videoTheme(v).theme, false) : "";
}

/** 绑定了家庭成员的人偶：“Person 1 is Leo, a 3-year-old boy, …”（衣服跟视频节日） */
function castText(v: ShortVideo, s: ShortShot): string {
  const fam = castOf(v.families, famOf(s, v));
  if (!fam || !s.layout) return "";
  const th = videoTheme(v).theme;
  const who = figuresOf(s.layout).flatMap((f, k) => {
    const m = fam.members.find((x) => x.id === f.memberId);
    return m ? [`Person ${k + 1} is ${memberText(m, th)}.`] : [];
  });
  // 家庭的族裔写在家庭资料里：不写的话出图模型会随便挑（车里自拍之外的镜头也一样）
  const from = fam.about.en.replace(/\s+(in|with)\b.*$/, "").trim();
  if (!who.length) return "";
  const outdoor = !!shotScene(v, s)?.sc.outdoor;
  return `People (the same real people in every shot of this family; match their age, height, hair and clothes${from ? `; they are ${from}` : ""}): ${who.join(" ")} ${footwearText(outdoor)}`;
}

function footwearText(outdoor: boolean): string {
  return outdoor
    ? "Everyone's shoes are plain solid-color sneakers with no logo, swoosh or stripes."
    : "Indoors everyone wears socks or plain house slippers, never sneakers.";
}

/** 空场景参考图：只有房间和主题布置，没有人、没有产品 */
/** 场地照片照着这一镜的 3D 画面出：房子、草坪、树的左右和 3D 一样 */
function sceneComp(v: ShortVideo, s: ShortShot): string | null {
  const f = s.compFile ? path.join(videoDir(v.projectId, v.id), s.compFile) : null;
  return f && fs.existsSync(f) ? f : null;
}

function scenePromptOf(me: NonNullable<ReturnType<typeof shotScene>>, withLayout = false): string {
  return [
    occasionRule(me.sh.theme, me.sh.themeText),
    withLayout ? sceneLayoutTxt(me.sc.outdoor) : "",
    me.sc.outdoor
      ? "Vertical 9:16 ordinary smartphone photo of this empty outdoor place, taken at adult eye level, natural everyday daylight, real lived-in neighborhood, not a showroom or 3D render."
      : `Vertical 9:16 ordinary smartphone photo of an empty room, taken at adult eye level from the open side of the room, everyday indoor light${/daylight|daytime|natural light/i.test(me.sc.description) ? ", all lamps switched off" : ""}, lived-in but tidy, real home, not a showroom or 3D render.`,
    sceneText(me.sc, me.ver, me.sh),
    me.sc.special.trim() ? `Special requirements (must follow): ${me.sc.special.trim()}` : "",
    "Nobody in the photo: no people, no hands, no pets. No bicycles, balance bikes or ride-on toys. No cardboard boxes, shipping boxes or packaging. No text, logos or watermarks.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** 声音：关 = 不写；开 = 只要环境音和动作声效；自拍 = 拿手机的人说一句台词 */
function soundPrompt(v: ShortVideo, s: ShortShot, filmer: string): string {
  if (s.hook?.selfie) {
    const line = (s.hook.line ?? "").trim().replace(/"/g, "'");
    return `${DIRECT_ADDRESS_RULE} ${filmer || "The presenter"} looks into the lens and says: "${line}". Audio: only that spoken line plus ambient sound and the sounds of the actions on screen; no music, nobody else speaks.`;
  }
  if (!shotSound(v, s)) return "";
  const voice = [s.description, s.motionPrompt].find(hasFilmerVoice);
  if (voice) return `Audio: carry out the operator's scripted off-screen speech from behind the camera only. If no exact words are given, use one brief English line matching the cue. No music. Spoken cue in the shot: ${voice}`;
  return "Audio: ambient sound and the sound effects of the actions on screen. Use only explicitly scripted dialogue; no music.";
}

function videoPromptOf(v: ShortVideo, s: ShortShot, followsGreybox = false): string {
  const th = shotOccasion(v, s);
  const opening = openingBlocking(v, s);
  return [
    opening ? `Opening 3D positions (authoritative):\n${opening}` : "",
    occasionRule(th.theme, th.themeText),
    videoDirection(v, s, followsGreybox),
    SPOKEN_LANGUAGE_RULE,
    allowedPropPrompt(shotSetDressing(v, s)),
    fullProductShot(s) ? PRODUCT_FRAMING_RULE : "",
    showsProduct(s) ? PRODUCT_LOGO_RULE : "",
    shotHasPeople(s) ? `Scripted interaction (the staged cast and positions take precedence): ${withoutFilmerGestures(s.description)}\n${PRODUCT_MOTION_RULE}` : "",
    ...((s.layout?.sceneMotion ?? []).map((track) => {
      const fig = figuresOf(s.layout!).findIndex((f) => `figure:${f.id}` === track.target);
      const subject = track.target === "product" ? "Product" : `Person ${fig + 1}`;
      return `${subject} follows the staged motion, with offsets in metres (room x, y, height) and heading change in degrees: ${track.keys.map((k) => `${Math.round(k.time * 100)}%: (${k.x}, ${k.y}, ${k.z}), ${k.yaw}°`).join("; ")}.`;
    })),
  ].filter(Boolean).join("\n");
}

const showsProduct = (s: ShortShot) => s.hook?.scene !== "car" && !s.endCard && !/^\s*(无产品|没有产品|不出现产品)/.test(s.productNote);
const fullProductShot = (s: ShortShot) => showsProduct(s) && !/特写|近景|close/i.test(s.camera);

function videoDirection(v: ShortVideo, s: ShortShot, followsGreybox: boolean): string {
  if (s.hook?.scene === "car")
    return `${dropCameraMoves(withoutFilmerGestures(s.motionPrompt))}\nCamera: the phone is mounted at this angle for the whole clip; the camera does not zoom, push in, pan or drift.\nThe product does not appear in this clip: no tricycle, bike, stroller or ride-on toy. Same person, wardrobe, car interior and light as the first frame throughout; nobody else appears. Looks like real phone footage for TikTok: natural speed, casual and unposed. No text overlays.\n${OFF_CAMERA_RULE}\n${soundPrompt(v, s, selfieWho(v, s))}`;
  // 画面里没人，产品不能自己动。
  const still = !shotHasPeople(s);
  const op = operatorPrompt(s.hook?.selfie ? undefined : filmerText(v, s));
  const au = soundPrompt(v, s, s.hook?.selfie ? selfieWho(v, s) : filmerText(v, s));
  const sp = specialText(v, s);
  const riding = (s.layout ? figuresOf(s.layout) : []).some((f) => f.onProduct);
  const pedals = !followsGreybox && s.layout?.bike && rigOf(v)?.footY !== undefined ? `The two pedals stay 180° apart${riding ? " and go round in opposite directions" : ""}.\n` : "";
  const steer = `${s.layout?.bike && rigOf(v) && !still ? "The handlebar and front wheel turn together; the rear wheels never steer.\n" : ""}${s.layout?.bike && noPushBar(v.projectId) ? `${NO_PUSH_BAR} Nothing grows out of it.\n` : ""}`;
  // 骑向镜头时车越来越大、角度一直变，模型最容易画错结构：改成横着骑过画面
  const motion0 = dropSlow(dropGlare(withoutFilmerGestures(s.motionPrompt.replace(/^English:\s*/i, ""))));
  const motion = riding ? dropCameraMoves(motion0).replace(/\b(?:straight |directly )?(?:toward|towards|at|into) (?:the )?(?:camera|lens|viewer|parents|mom|dad|mommy|daddy|them)\b/gi, "forward across the frame, front wheel first") : dropCameraMoves(motion0);
  const cameraPath = s.layout?.cameraPath;
  const moving = !s.hook?.selfie && (cameraPath ? cameraPath.feel > 0 || cameraPathMotion(cameraPath).length > 0 : !!s.layout?.move && s.layout.move.kind !== "static");
  const shotMove = s.hook?.selfie ? "Camera: the phone is mounted and stays at this angle throughout; no zoom, push, pan or drift." : moveText(s.layout);
  // 视频模型常在后半段凭空加一个小孩：写死画面里一共几个人、叫什么
  const famM = castOf(v.families, famOf(s, v))?.members ?? [];
  const figs = s.layout ? figuresOf(s.layout) : [];
  const names = figs.map((f) => famM.find((m) => m.id === f.memberId)?.name).filter(Boolean);
  const outdoor = !!shotScene(v, s)?.sc.outdoor;
  const cast = !still && figs.length && names.length === figs.length
    ? ` Exactly ${figs.length} ${figs.length === 1 ? "person" : "people"} (${names.join(", ")}) from the first to the last frame: nobody walks in, steps out from behind anyone or appears later. ${footwearText(outdoor)}`
    : "";
  const stay = followsGreybox ? "Keep the product's shape, parts and logo consistent from first to last frame. Follow the subjects' three-dimensional motion in the reference video.\n" : still
    ? `The product stands still on the ground for the whole clip: it never rolls, turns, slides or moves by itself, and its wheels do not spin.${moving ? " Only the camera moves." : " Nothing moves except natural ambient motion in the background."}\n`
    : `The product keeps its exact shape, parts and logo in every frame.${s.hook?.scene === "car" ? "" : " It never stands upright by itself: whenever nobody rides it, a hand keeps gripping its handlebar or it leans on something it visibly touches."}${riding ? ` The rider is already seated and ${rigOf(v)?.footY !== undefined ? "pedals" : "pushes along with both feet"} forward at a normal kid's pace, front wheel first; never backward or toward the camera.${s.layout?.bike ? ` ${rideDirText(s.layout)}`.trimEnd() : ""}` : ""}
`;
  return `${motion ? `${motion}\n` : ""}${sp ? `${sp}\n` : ""}${shotMove}${s.hook?.selfie ? "" : " Follow any scripted gaze or expression. Otherwise nobody looks into the lens."}\n${op}\n${stay}${pedals}${steer}${still ? "Same place and lighting as the first frame throughout; no people appear." : `Same people, wardrobe, room and lighting as the first frame throughout; no new people appear.${cast}`} Looks like real phone footage a parent shot for TikTok: real-time 1x speed, never slow motion (a young child moves quick and a little jerky), ${followsGreybox ? "" : "no smooth cinematic camera glide, "}casual unposed behavior.${still ? "" : " Faces change naturally unless the shot calls for holding a smile or pose."} No text overlays.${au ? `\n${au}` : ""}`;
}

async function unitPrice(kind: JobKind, s: ShortShot, v: ShortVideo, seconds: number): Promise<number> {
  let unit: number = kind === "video" ? videoUsdPerSec(s, v.resolution) : kind === "frame" ? frameModelOf(s).usd : FRAME_USD_FALLBACK;
  try {
    const est =
      jobModelOf(kind, s) !== FRAME_MODEL
        ? { usd: NaN }
        : await estimate(FRAME_MODEL, { prompt: "estimate", quality: "high", resolution: "2k", aspect_ratio: "9:16" });
    if (Number.isFinite(est.usd) && est.usd > 0) unit = kind === "video" ? est.usd / (seconds || VIDEO_MIN_SEC) : est.usd;
  } catch {
    /* 估价失败时用实测单价 */
  }
  return Math.round(unit * 10000) / 10000;
}

interface Prepared {
  v: ShortVideo;
  s: ShortShot;
  kind: JobKind;
  seconds: number;
  prompt: string;
  hash: string;
  unit: number;
  quote: Quote;
  referenceInput?: ReturnType<typeof referenceVideoInput>;
  /** 只重画车把：原首帧、裁哪一块、放大到多大 */
  patch?: { base: string; box: PatchBox; size: { width: number; height: number }; mask: MaskRect; plan: import("@/lib/bar-patch").BarPatchPlan };
}

async function prepare(videoId: string, shotId: string, kind: JobKind, seconds: number, reason: string, overLimit: boolean, fix: "" | "bar" = "", useReferenceVideo = false): Promise<Prepared> {
  const v = load(videoId);
  const s = v.shots.find((x) => x.id === shotId);
  if (!s) throw new Error("镜头不存在");
  if (kind !== "scene") {
    if (shotHasChineseSpeech(s) || hasChineseSpeech(migrateSpokenQuotes(reason))) throw new Error(SPEECH_BLOCK);
    const physicsBlock = balanceBikeBlock(v, s);
    if (physicsBlock) throw new Error(physicsBlock);
    const l = s.layout;
    if (l?.bike && s.hook?.scene !== "car" && !s.endCard) {
      if (fullProductShot(s)) {
        const model = modelFor(v.projectId, v.colorId);
        const cfg = noviceStageConfig(v);
        const { length: len, height, width } = cfg.rideKind === "balance" ? cfg : noviceProductDimensions(
          getProduct(v.projectId)?.bible.find((f) => f.key === "size")?.value,
          model ?? (v.studioProductOnly ? null : { lengthCm: null }), rigOf(v)?.gripY);
        const { safe, large } = productPresentation(l, len, height, width);
        if (!safe || !large) throw new Error(`产品${safe ? "拍得太小" : "贴边或没拍全"}：退回构图，在 3D 点「按构图规则对准」，再保存并确认构图。`);
        const groundBlock = v.studioProductOnly && !shotHasPeople(s) ? "" : productGroundBlock(l, len);
        if (groundBlock) throw new Error(groundBlock);
      }
      const pose = noviceStagePose(l);
      const rig = rigOf(v);
      if (pose.figures.some((f) => !f.onProduct && (f.bikeHold ? !holdHasContact(f, pose, rig) :
        wantsGrip(f) && gripCount(f, pose, rig) < (gripsBoth(f) ? 2 : 1))))
        throw new Error("人物的手没有碰到所选的握把或车座：打开 3D，调整姿势后再保存构图。");
    }
  }
  if (kind === "video" && s.hook?.selfie && !s.hook.line?.trim()) throw new Error("对镜台词必填：在「生成视频」旁边填");
  const checks = {
    checkSpend: shortCheckSpend(v),
    storyCheckUsd: kind !== "scene" && brainKey() && storyStale(v) ? STORY_CHECK_USD : 0,
    visualCheckUsd: visionReady() ? visualCheckUsd(kind) : 0,
  };
  const blockedStory = kind !== "scene" && brainKey() ? storyBlock(v, shotId, kind) : "";
  const held: GenJob[] = reservedOf(videoId).map((r) => ({ id: `held-${r.shotId}`, videoId, shotId: r.shotId, kind: r.kind, model: "", paramsHash: "", seconds: 0, estUsd: r.usd, actualUsd: null, status: "submitting", requestId: null, reason: "", isTest: false, hasOutput: false, error: null, createdAt: new Date().toISOString() }));
  const jobs = [...listJobs(videoId).map(toJobView), ...held];
  if (fix === "bar") {
    if (kind !== "frame") throw new Error("只有首帧能只重画车把");
    const base = s.frameJobId ? getJob(s.frameJobId) : null;
    const file = base ? jobFilePath(base) : null;
    const fc = s.frameCheck?.jobId === s.frameJobId ? s.frameCheck : undefined;
    const th = shotOccasion(v, s);
    const decor = occasionRule(th.theme, th.themeText);
    if (fc?.issues.some(isFilmerHandIssue) || (base && (typeof base.input.prompt !== "string" || !base.input.prompt.includes(OFF_CAMERA_RULE)))) throw new Error("请用新规则重出整张首帧；只修车把不能保证手和胳膊不入镜。");
    if (!base || !file || !fs.existsSync(file)) throw new Error("这一镜还没有首帧");
    if (typeof base.input.prompt !== "string" || !base.input.prompt.includes(decor) || fc?.issues.some(isUnscriptedPropIssue)) throw new Error("请按当前节日或场合重新生成整张首帧；只修车把不会移除装饰或道具。");
    if (!fc?.bar) throw new Error("还没量过车把：先点「用最新规则重新检查」");
    await ensureHandlebar(v.projectId);
    const ref = handlebarRef(v.projectId);
    if (!ref || !fs.existsSync(ref.file)) throw new Error("没有车把裁图：产品资料里要有正后方或正前方实物照");
    const { width = 0, height = 0 } = await sharp(file).metadata();
    const plan = barPatchPlan(width, height, fc.bar.points, fc.bar.expected, fc.bar.seen);
    if (!plan) throw new Error("车把标的点不清楚，裁不出车把这一块：只能整张重出");
    const prompt = `${barPatchPrompt(plan, getProduct(v.projectId)?.name ?? "")} ${OFF_CAMERA_RULE} ${SPOKEN_LANGUAGE_RULE} ${allowedPropPrompt(shotSetDressing(v, s))} ${decor}`;
    const hash = paramsKey("frame", { prompt, resolution: BAR_PATCH_MODEL, frameJobId: base.id });
    const quote = quoteJob({ kind, shot: s, video: v, jobs, paramsHash: hash, unitUsd: BAR_PATCH_USD, seconds: 0, reason, overLimit, ...checks });
    quote.model = BAR_PATCH_MODEL;
    if (blockedStory) quote.blocked.push(blockedStory);
    quote.resolution = `只擦掉横杆中段和立管上半截重画，握把和手不动：从原图裁 ${plan.box.width}×${plan.box.height}，放大到 ${plan.size.width}×${plan.size.height}（约 ${((plan.size.width * plan.size.height) / 1e6).toFixed(2)} 百万像素）再贴回`;
    const overTrial = trialBlock(quote.approvalUsd);
    if (overTrial) quote.blocked.push(overTrial);
    return { v, s, kind, seconds: 0, prompt, hash, unit: BAR_PATCH_USD, quote, patch: { base: base.id, box: plan.box, size: plan.size, mask: plan.mask, plan } };
  }
  const secs = kind === "video" ? Math.round(seconds) : 0;
  const me = kind === "scene" ? shotScene(v, s) : null;
  if (kind === "scene" && !me) throw new Error("本镜还没有场地");
  if (kind === "frame") await ensureHandlebar(v.projectId);
  const reference = kind === "video" && useReferenceVideo;
  const greybox = reference ? currentCameraExport(v, s) : undefined;
  const promptShot = greybox?.cameraPath && s.layout ? { ...s, layout: { ...s.layout, cameraPath: greybox.cameraPath } } : s;
  let prompt = kind === "video" ? promptForVideo(v, promptShot, reference) : kind === "scene" ? scenePromptOf(me!, !!sceneComp(v, s)) : promptForFrame(v, s);
  if (reference) prompt += "\nUse the rendered reference video only for camera motion, subject movement and timing. Follow the whole motion path without copying the proxy geometry, materials or lighting. Preserve the first reference image's photorealistic appearance.";
  if (kind !== "scene" && hasChineseSpeech(prompt)) throw new Error(SPEECH_BLOCK);
  // 5000 字上限只有 Sunburst（首帧选 Sunburst、场地参考图）有；Seedream 不拦
  if ((kind === "scene" || (kind === "frame" && frameModelOf(s).id === "sunburst")) && prompt.length > 5000) throw new Error(`提示词 ${prompt.length} 字符，超过 Sunburst 的 5000 上限：首帧换成 Seedream 4.5 就能出`);
  const hash = paramsKey(kind, { prompt, seconds: secs, resolution: reference ? `${REFERENCE_VIDEO_MODEL}:${REFERENCE_VIDEO_RESOLUTION}:${greybox?.video ?? ""}` : kind === "video" ? v.resolution : kind === "frame" ? jobModelOf(kind, s) : "", frameJobId: kind === "video" ? s.frameJobId : kind === "scene" ? `${me!.sc.id}:v${me!.ver.v}` : s.compFile });
  let referenceInput: Prepared["referenceInput"];
  let pricing: ReturnType<typeof referenceVideoPrice> | undefined;
  if (reference) {
    if (!greybox || !s.layout || !/^camera-[a-f0-9-]+-video\.mp4$/.test(greybox.video)) throw new Error("先打开 3D 镜头移动时间轴，导出这一镜的 3D 预览视频");
    if (s.stage !== "frame_ok" && s.stage !== "video_ready") throw new Error("请先通过首帧检查；已采用的镜头需要先退回返工");
    if (!Number.isFinite(secs) || secs < VIDEO_MIN_SEC || secs > VIDEO_MAX_SEC) throw new Error(`生成时长必须在 ${VIDEO_MIN_SEC}–${VIDEO_MAX_SEC} 秒之间`);
    const first = s.frameJobId ? getJob(s.frameJobId) : null;
    const file = first && jobFilePath(first);
    const greyFile = path.join(videoDir(v.projectId, v.id), greybox.video);
    if (!first || first.videoId !== v.id || first.shotId !== s.id || !file || !fs.existsSync(file) || !fs.existsSync(greyFile)) throw new Error("找不到第一张画面或 3D 预览视频，请重新选择第一张画面或导出 3D 预览视频");
    const creds = getHfCreds();
    if (!creds.keyId || !creds.secret) throw new Error("请先在设置里配置 Higgsfield");
    const [image, video] = await Promise.all([
      uploadFile(await fs.promises.readFile(file), first.outputMime ?? "image/png", creds),
      uploadFile(await fs.promises.readFile(greyFile), "video/mp4", creds),
    ]);
    referenceInput = referenceVideoInput(prompt, image, video, secs, s.layout.aspect < 1 ? "9:16" : "16:9", shotSound(v, s));
    pricing = referenceVideoPrice((await estimate(REFERENCE_VIDEO_MODEL, referenceInput, creds)).usd, secs);
  }
  const unit = pricing?.unit ?? await unitPrice(kind, s, v, secs);
  const quote = quoteJob({ kind, shot: s, video: v, jobs, paramsHash: hash, unitUsd: unit, seconds: secs, reason, overLimit, ...checks });
  if (reference && pricing) {
    quote.model = REFERENCE_VIDEO_MODEL;
    quote.resolution = REFERENCE_VIDEO_RESOLUTION;
    quote.pricing = pricing.label;
  }
  if (blockedStory) quote.blocked.push(blockedStory);
  if (kind === "frame" && !s.endCard && s.hook?.scene !== "car" && !s.compFile) quote.blocked.push("这张 3D 构图要更新：先点「退回构图」，再点「自动摆好（免费）」或进入 3D 保存构图。");
  if (kind === "video" && s.frameJobId) {
    const sourcePrompt = getJob(s.frameJobId)?.input.prompt;
    const fc = s.frameCheck?.jobId === s.frameJobId ? s.frameCheck : undefined;
    if (fc?.issues.some(isFilmerHandIssue) || typeof sourcePrompt !== "string" || !sourcePrompt.includes(OFF_CAMERA_RULE))
      quote.blocked.push("请先退回构图并重出首帧，确保拍摄者的手和胳膊不入镜，再生成视频。");
  }
  if (kind !== "scene") {
    const own = promptConflicts(s, rigOf(v));
    const extra = kind === "frame" ? [...new Set([...shotChecks(s, basisOf(s, placeOf(v, s))), ...castConflicts(v, s)])].filter((m) => !own.some((c) => c.msg === m)) : [];
    quote.conflicts = [...own, ...extra.map((msg) => ({ msg, fix: "text" as const }))];
  }
  // 场地还没定场地照片：每镜背景会各画各的，先定一张（所有产品共用这个场地）
  const place = kind === "frame" ? shotScene(v, s) : null;
  if (place && !sceneRefVersion(place.sc, place.ver)) {
    quote.sceneRef = place.sc.name;
    quote.blocked.push(`「${place.sc.name}」还没定场地照片：不定的话每一镜的背景会画得不一样。先点下面的按钮定一张`);
  }
  // 拍得到车的左/右面却没有这一面的实物照：侧面零件只能靠猜，车会画变形
  // 工厂 3D 文件转的精确模型：同角度模型图已经画准了这一面的零件，不用再拦
  if (kind === "frame" && s.layout?.bike && !v.studioProductOnly && !(modelPrecision(modelFor(v.projectId, v.colorId)) === "exact" && (await angleRef(v, s)))) {
    await ensureMirrors(v.projectId);
    const angles = sidePhotos(v.projectId).map((a) => a.angle);
    const need = missingSidePhoto(productView(s.layout), angles);
    if (need) {
      quote.photoNeed = need;
      quote.blocked.push(`这一镜拍的是车的${need}，产品资料里还没有这一面的实物照：出图 AI 只能猜这一面的零件，车会画变形。先上传一张「${need}」实物照（免费）。左右长得一样的产品，也可以在产品资料里选「左右一样」，平台自动翻转另一面的照片`);
    }
  }
  const overTrial = trialBlock(quote.approvalUsd);
  if (overTrial) quote.blocked.push(overTrial);
  return { v, s, kind, seconds: secs, prompt, hash, unit, quote, referenceInput };
}

export async function quoteJobAction(videoId: string, shotId: string, kind: JobKind, seconds: number, reason: string, overLimit: boolean, fix: "" | "bar" = "", useReferenceVideo = false): Promise<Result<Quote>> {
  try {
    return { result: (await prepare(videoId, shotId, kind, seconds, reason, overLimit, fix, useReferenceVideo)).quote };
  } catch (e) {
    return fail(e);
  }
}

type AutopilotQuote = AutopilotEstimate & {
  blockers: string[];
  storyIssues: { shotId: string; kind: StoryIssueKind; quote: string; why: string }[];
};

function autopilotSpent(v: ShortVideo, jobs: GenJob[]): number {
  return shortSpend(jobs, shortCheckSpend(v)) + (v.music?.usd ?? 0) + (v.voice?.usd ?? 0);
}

function hasCurrentAutopilotExport(v: ShortVideo): boolean {
  const versions = listExportVersions(v.id);
  const hooks = hooksOf(v);
  const picked = v.exportHooks?.length ? hooks.filter((h) => v.exportHooks!.includes(h.id)) : hooks.slice(0, 1);
  const exports = picked.length ? picked : [null];
  return exports.every((hook) => {
    const current = [...(hook ? hookParts(v, hook) : []), ...bodyOf(v)].filter((s) => s.stage === "accepted" && (!!s.videoJobId || s.endCard));
    return versions.some((version) => {
      if (version.hookId !== (hook?.id ?? null) || version.snapshot.shots.length !== current.length) return false;
      const savedHook = version.snapshot.hook;
      const sameHook = hook?.hook
        ? !!savedHook &&
          savedHook.id === hook.id &&
          savedHook.name === hook.hook.name &&
          savedHook.libId === hook.hook.libId &&
          savedHook.libName === hook.hook.libName &&
          savedHook.effect === hook.hook.effect &&
          savedHook.caption === hook.caption
        : !savedHook;
      if (!sameHook) return false;
      if (
        version.snapshot.captions !== (v.captions !== false) ||
        (version.snapshot.sound ?? true) !== (v.exportSound !== false) ||
        version.snapshot.music !== (!!v.music && v.musicOn !== false) ||
        version.snapshot.voice !== (!!v.voiceOn && !!v.voice?.lines.some((l) => l.file)) ||
        version.snapshot.resolution !== v.resolution
      )
        return false;
      return current.every((s) => {
        const saved = version.snapshot.shots.find((x) => x.id === s.id);
        return !!saved &&
          saved.frameJobId === s.frameJobId &&
          saved.videoJobId === s.videoJobId &&
          saved.useSeconds === s.useSeconds &&
          saved.trimStart === s.trimStart &&
          saved.caption === s.caption;
      });
    });
  });
}

async function makeAutopilotQuote(v: ShortVideo): Promise<AutopilotQuote> {
  const jobs = listJobs(v.id).map(toJobView);
  const framePrices = new Map<string, number>();
  const videoPrices = new Map<string, number>();
  for (const s of v.shots) {
    if (s.endCard || s.stage === "accepted") continue;
    const frameUnit = await unitPrice("frame", s, v, 0);
    framePrices.set(s.id, frameUnit);
    const seconds = Math.max(VIDEO_MIN_SEC, Math.round(s.genSeconds));
    const videoUnit = await unitPrice("video", s, v, seconds);
    videoPrices.set(s.id, Math.round(videoUnit * seconds * 1000) / 1000);
  }
  const estimate = estimateAutopilot(v, jobs, {
    frameUsd: (s) => framePrices.get(s.id) ?? frameModelOf(s).usd,
    videoUsd: (s) => videoPrices.get(s.id) ?? Math.round(videoUsdPerSec(s, v.resolution) * Math.max(VIDEO_MIN_SEC, Math.round(s.genSeconds)) * 1000) / 1000,
    musicUsd: musicUsd(musicSeconds(v)),
    storyCheckUsd: brainKey() && storyStale(v) ? STORY_CHECK_USD : 0,
    visualCheckUsd: visionReady() ? visualCheckUsd : undefined,
  });
  const blockers: string[] = [];
  const storyIssues: AutopilotQuote["storyIssues"] = [];
  const storyIssueKeys = new Set<string>();
  const creds = getHfCreds();
  if (!creds.keyId || !creds.secret) blockers.push("还没填 Higgsfield Key：先到左边「设置」填写");
  if (v.autopilot?.status === "running") blockers.push("整条视频正在自动做，先等它完成或暂停");
  for (const s of v.shots) {
    if (s.endCard || s.stage === "accepted") continue;
    const passedFrame = ["frame_ok", "video_ready"].includes(s.stage);
    const kind = passedFrame ? "video" : "frame";
    for (const issue of storyBlockIssues(v, s.id, kind)) {
      const key = storyKey(issue);
      if (storyIssueKeys.has(key)) continue;
      storyIssueKeys.add(key);
      storyIssues.push({ shotId: issue.shotId, kind: issue.kind, quote: issue.quote, why: issue.why });
    }
    const storyWhy = storyBlock(v, s.id, kind);
    if (storyWhy && !blockers.includes(storyWhy)) blockers.push(storyWhy);
  }
  const trialWhy = trialBlock(estimate.cap);
  if (trialWhy) blockers.push(trialWhy);
  const spent = autopilotSpent(v, jobs);
  const neededBudget = Math.round((spent + estimate.cap) * 100) / 100;
  if (budgetOf(v) + 1e-9 < neededBudget)
    blockers.push(`要先把这条视频预算提高到 $${neededBudget.toFixed(2)}`);
  return { ...estimate, blockers, storyIssues };
}

export async function quoteAutopilotAction(videoId: string): Promise<Result<AutopilotQuote>> {
  try {
    return { result: await makeAutopilotQuote(load(videoId)) };
  } catch (e) {
    return fail(e);
  }
}

export async function startAutopilotAction(videoId: string, approvedTotal: number): Promise<Result<StudioState>> {
  try {
    const quote = await quoteAutopilotAction(videoId);
    if (quote.error || !quote.result) throw new Error(quote.error ?? "算不出整条视频价格");
    if (quote.result.blockers.length) throw new Error(quote.result.blockers.join("；"));
    if (!Number.isFinite(approvedTotal) || Math.abs(quote.result.total - approvedTotal) > 0.005)
      throw new Error("价格变了，请重新点");
    const v = load(videoId);
    if (v.autopilot?.status === "running") throw new Error("整条视频正在自动做");
    const jobs = listJobs(videoId).map(toJobView);
    v.autopilot = {
      status: "running",
      approvedUsd: quote.result.total,
      capUsd: quote.result.cap,
      startSpent: autopilotSpent(v, jobs),
      tries: {},
      notes: [],
      at: new Date().toISOString(),
    };
    delete v.autopilot.why;
    saveShortVideo(v);
    let actor = null;
    try {
      actor = await currentActor();
    } catch {
      /* 后台或本地操作没有登录态时按系统记录 */
    }
    logAction(actor, {
      projectId: v.projectId,
      videoId,
      action: "整条一次批准",
      detail: `整条一次批准：约 $${quote.result.total.toFixed(2)}，上限 $${quote.result.cap.toFixed(2)}`,
      usd: quote.result.total,
    });
    refresh(v);
    void autopilotTick(videoId);
    return { result: state(videoId) };
  } catch (e) {
    return { ...fail(e), result: getShortVideo(videoId) ? state(videoId) : undefined };
  }
}

export async function pauseAutopilotAction(videoId: string): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    if (v.autopilot?.status === "running") {
      v.autopilot = { ...v.autopilot, status: "paused", why: "你点了暂停" };
      saveShortVideo(v);
      refresh(v);
    }
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

/** 原模型的渲染图在 short-refs/，颜色款的在 short-refs/<colorId>/ */
const refDir = (projectId: string, colorId?: string | null) => path.join(cadDir(projectId), "short-refs", ...(colorId ? [colorId] : []));

/** 产品参考图：选了颜色款用该颜色的实物照，否则用产品照；都没有就用 3D 模型渲染的参考图。车身贴纸跟在 Logo 后面 */
type RefFile = { file: string; mime: string; angle?: string; kind?: string };
export async function productRefFiles(projectId: string, colorId?: string | null): Promise<RefFile[]> {
  return productRefFilesSync(projectId, colorId);
}

function productRefFilesSync(projectId: string, colorId?: string | null): RefFile[] {
  const assets = listAssets(projectId).filter((a) => a.mime !== "image/svg+xml" && fs.existsSync(assetPath(a)));
  const ref = (a: (typeof assets)[number]): RefFile => ({ file: assetPath(a), mime: a.mime, angle: a.angle ?? undefined, kind: a.kind });
  const color = colorId ? assets.filter((a) => a.kind === "color_photo" && a.colorId === colorId) : [];
  const photos = (color.length ? color : productPhotos(assets)).slice(0, 5).map(ref);
  const renders = PRODUCT_REF_VIEWS.map((r) => path.join(refDir(projectId, colorId), `${r.name}.png`)).filter((f) => fs.existsSync(f)).map((file) => ({ file, mime: "image/png", kind: "render" }));
  const logo = assets.filter((a) => a.kind === "logo").slice(0, 1).map(ref);
  const stickers = assets.filter((a) => a.kind === "sticker").slice(0, 3).map(ref);
  const product = photos.length ? photos : renders;
  return product.length ? [...product, ...logo, ...stickers] : [];
}

const extraText = (f: RefFile) =>
  f.kind === "logo"
    ? "is the brand logo artwork: the lettering on the product reads exactly like this, never mirrored"
    : f.kind === "sticker"
      ? "is a sticker on the product: show it only where the real photos show it"
      : f.kind === "render"
        ? "is a 3D render of the product from another angle (no real photo yet): copy part shapes, colors and logo only; which way the product faces comes only from the 3D blocking"
      : !f.angle
        ? "is another real product photo: copy part shapes, colors and logo only; which way the product faces comes only from the 3D blocking"
        : photoAngle(f.angle)
          ? `is another real product photo (${f.angle}), taken from a different angle than this shot: copy part shapes, colors and logo only, never which way it faces`
          : `is a real close-up of the product (${f.angle}): copy that part, and any logo exactly as and where it appears there`;

/** 附带的产品照：已发的不重发；和这一镜方向差太多、另一侧、没写左右的不发；每张都在提示词里写明是什么（不写，出图 AI 会把几个方向混着画） */
function extraRefs(v: ShortVideo, s: ShortShot, plan: RefPart[], room: number): (RefFile & { text: string })[] {
  if (s.hook?.scene === "car" || room <= 0) return [];
  const files = productRefFilesSync(v.projectId, v.colorId);
  const sent = new Set(plan.flatMap((r) => (r.src ? [r.src] : [])));
  const pv = s.layout?.bike ? productView(s.layout) : null;
  const pick = files.filter((f) => !sent.has(f.file) && (!pv || !f.angle || extraPhotoOk(pv, f.angle)));
  const list = pick.length || sent.size ? pick : files.filter((f) => !f.angle).slice(0, 1);
  const bar = s.layout?.bike ? readyHandlebar(v.projectId) : null;
  return [...(bar ? [{ file: bar.file, mime: "image/png", text: handlebarRefText(bar.from) }] : []), ...list.map((f) => ({ ...f, text: extraText(f) }))].slice(0, room);
}

const packOf = (v: ShortVideo, s: ShortShot) =>
  s.hook?.scene === "car" || !findTemplate(v.templateId).needsPackaging ? [] : listAssets(v.projectId).filter((a) => a.kind === "packaging_photo" && fs.existsSync(assetPath(a))).slice(0, 3);

/** 用 3D 模型按本镜机位角度渲染的产品参考图（免费），锁住产品朝向 */
function angleRefPath(v: ShortVideo, s: ShortShot): string | null {
  if (!s.compFile || !s.layout?.bike) return null;
  const m = modelFor(v.projectId, v.colorId);
  if (!m || !fs.existsSync(modelPath(m))) return null;
  return path.join(videoDir(v.projectId, v.id), `angle-${m.colorId ? `${m.id.slice(0, 8)}-` : ""}${s.compFile.replace(/\.png$/, "")}.png`);
}

/** 保存 3D 构图时浏览器顺带截下来（不再用 Blender）；没有就要重新保存构图 */
async function angleRef(v: ShortVideo, s: ShortShot): Promise<string | null> {
  const out = angleRefPath(v, s);
  return out && fs.existsSync(out) ? out : null;
}

/** 出首帧前免费自检：要发给 AI 的东西都在不在。缺构图图 / 同角度产品图的可以一键重存补齐 */
export async function frameCheckAction(videoId: string, shotId: string): Promise<{ name: string; ok: boolean; fix?: "recap"; warn?: true }[]> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    if (!s || s.hook?.scene === "car") return [];
    const out: { name: string; ok: boolean; fix?: "recap"; warn?: true }[] = [];
    const comp = s.compFile ? path.join(videoDir(v.projectId, v.id), s.compFile) : null;
    out.push({ name: "3D 构图图", ok: !!comp && fs.existsSync(comp), fix: "recap" });
    if (compStale(v, s)) out.push({ name: "构图用的是现在的产品模型", ok: false, fix: "recap" });
    const ap = angleRefPath(v, s);
    if (modelPrecision(modelFor(v.projectId, v.colorId)) !== "none" && ap) out.push({ name: "同角度产品图", ok: fs.existsSync(ap), fix: "recap" });
    const me = shotScene(v, s);
    const refV = me ? sceneRefVersion(me.sc, me.ver) : null;
    if (refV?.refJobId) {
      const j = getJob(refV.refJobId);
      const f = j && jobFilePath(j);
      if (!f || !fs.existsSync(f)) out.push({ name: "场地参考照文件不在了：这次背景照文字画；要更像场地，到「场地」重出一张参考照", ok: false, warn: true });
    }
    const refs = (await productRefFiles(v.projectId, v.colorId)).length;
    const real = listAssets(v.projectId).some((a) => a.kind === "product_photo" || a.kind === "white_photo");
    if (!real && refs) out.push({ name: "没有产品实物照，只能参考 3D 渲染图，出来的车可能不像：到「产品资料」上传 2–3 张实物照", ok: false, warn: true });
    else out.push({ name: "产品照", ok: refs > 0 });
    const fp = promptForFrame(v, s);
    out.push({ name: `提示词 ${fp.length} 字`, ok: fp.length <= frameLimit(frameModelOf(s).id) });
    if (!s.hook?.selfie && findTemplate(v.templateId).look !== "cinematic") {
      out.push({ name: "随手拍那句在提示词里", ok: /Handheld phone snapshot/.test(fp) });
      const body = v.shots.filter((x) => !x.hook && !x.endCard && x.layout);
      if (body.length >= 2 && body.includes(s)) {
        out.push({ name: "拍法有变化（站着拍 / 蹲低拍 / 特写混着用）", ok: new Set(body.map((x) => camKind(x.layout!))).size >= 2, warn: true });
      }
    }
    return out;
  } catch {
    return [];
  }
}

/** 构图里有车、却是在换产品模型之前存的：车的样子、座位点都过期了，要重存 */
function compStale(v: ShortVideo, s: ShortShot): boolean {
  if (!s.compFile || !s.layout?.bike || s.hook?.selfie) return false;
  const m = modelFor(v.projectId, v.colorId);
  const f = m ? modelPath(m) : "";
  return !!f && fs.existsSync(f) && compSavedAt(s.compFile) < fs.statSync(f).mtimeMs;
}

/** 一键摆好收尾核对：构图存了、却没有同角度产品图（或换模型前存的）的镜头 */
export async function angleGapsAction(videoId: string): Promise<string[]> {
  const v = getShortVideo(videoId);
  if (!v || modelPrecision(modelFor(v.projectId, v.colorId)) === "none") return [];
  return v.shots.filter((s) => s.compFile && !s.hook?.selfie && angleRefPath(v, s) && (!fs.existsSync(angleRefPath(v, s)!) || compStale(v, s))).map((s) => s.id);
}

/** 保存同角度产品参考图（浏览器 3D 截图，PNG data URL），跟着当前 3D 构图走 */
/** 浏览器 3D 坏了时截出来的是全黑/全透明的一张：别存成构图，存了出首帧也白花钱 */
async function blankPng(bytes: Buffer) {
  const { channels } = await sharp(bytes).stats();
  return channels.every((ch) => ch.max - ch.min < 2);
}

export async function saveShortAngleAction(videoId: string, shotId: string, dataUrl: string): Promise<{ error?: string }> {
  try {
    const { v, s } = draftShot(videoId, shotId);
    const out = angleRefPath(v, s);
    if (!out) throw new Error("先保存带产品的 3D 构图");
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    const bytes = m ? Buffer.from(m[1], "base64") : null;
    if (!bytes || bytes.length < 1000 || bytes.length > 8 * 1024 * 1024) throw new Error("产品参考图无效");
    if (await blankPng(bytes)) throw new Error("产品参考图是空白的（浏览器的 3D 没画出来），刷新页面再保存");
    putFile(keyFromPath(out), bytes);
    return {};
  } catch (e) {
    return fail(e);
  }
}

/** 发给供应商的每张参考图按内容哈希另存一份（不会被改），日志记哈希，事后能查到当时到底发了哪几张 */
type SentRef = { name: string; sha256: string; file: string };
async function frameRefs(v: ShortVideo, s: ShortShot, sent: SentRef[] = []): Promise<string[]> {
  const fm = frameModelOf(s);
  const up = (bytes: Buffer, mime: string, name: string) => {
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const file = `${sha256.slice(0, 16)}.${mime.split("/")[1]?.replace("jpeg", "jpg") || "bin"}`;
    putFile(storageKey(v.projectId, "shorts", v.id, "sent-refs", file), bytes);
    sent.push({ name, sha256, file });
    return fm.id === "sunburst" ? uploadFile(bytes, mime) : uploadToFalHost(bytes, mime, name);
  };
  const car = s.hook?.scene === "car";
  await ensureMirrors(v.projectId);
  const files = car ? [] : await productRefFiles(v.projectId, v.colorId);
  if (!car && !files.length && !(v.studioProductOnly && await angleRef(v, s))) throw new Error("没有产品参考图：先上传产品照，或在短视频列表页用 3D 模型渲染参考图（免费）");
  const urls: string[] = [];
  const plan = refPlan(v, s);
  for (const r of plan) {
    const f = await r.file();
    if (!f) {
      console.warn(`[frameRefs] ${v.id.slice(0, 8)} #${v.shots.indexOf(s) + 1} 第 ${urls.length + 1} 张参考图文件不在：${r.text.slice(0, 60)}`);
      throw new Error(urls.length === 0 && s.compFile ? "3D 构图图片丢了：点「退回构图」，再点「一键摆好全部镜头」自动重存（免费）" : `第 ${urls.length + 1} 张参考图文件不在了，没出图也没扣出图的钱。刷新页面再试；还不行就把这一镜「退回构图」重存（免费）`);
    }
    urls.push(await up(readFile(keyFromPath(f)), "image/png", `ref-${urls.length + 1}.png`));
  }
  if (!car && findTemplate(v.templateId).needsPackaging) {
    const pk = packOf(v, s);
    if (!pk.length) throw new Error("开箱视频要先在产品页上传真实包装照片");
    for (const a of pk) urls.push(await up(readFile(keyFromPath(assetPath(a))), a.mime, `pack-${urls.length + 1}`));
  }
  for (const f of extraRefs(v, s, plan, fm.maxRefs - urls.length)) urls.push(await up(readFile(keyFromPath(f.file)), f.mime, `product-${urls.length + 1}`));
  return urls.slice(0, fm.maxRefs);
}

/** 免费：保存浏览器用 3D 模型渲染的一张产品参考图（PNG data URL） */
export async function saveProductRefAction(projectId: string, name: string, dataUrl: string): Promise<{ error?: string }> {
  try {
    if (!findLocalProject(projectId)) throw new Error("项目不存在");
    if (!PRODUCT_REF_VIEWS.some((r) => r.name === name)) throw new Error("参考图名称不对");
    const m = modelFor(projectId, null);
    if (!m || !fs.existsSync(modelPath(m))) throw new Error("请先在产品页上传 GLB 模型");
    const x = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    const bytes = x ? Buffer.from(x[1], "base64") : null;
    if (!bytes || bytes.length < 1000 || bytes.length > 8 * 1024 * 1024) throw new Error("参考图无效");
    putFile(keyFromPath(path.join(refDir(projectId, m.colorId), `${name}.png`)), bytes);
    revalidatePath(`/projects/${projectId}/shorts`);
    return {};
  } catch (e) {
    return fail(e);
  }
}

function keepActionText(l: SetLayout, prev: SetLayout | null) {
  const old = new Map(prev ? figuresOf(prev).map((f) => [f.id, f] as const) : []);
  for (const f of l.figures ?? []) {
    const o = old.get(f.id);
    if (f.action) f.actionEn = o?.action === f.action && o.actionEn ? o.actionEn : f.action.slice(0, 400);
    else delete f.actionEn;
  }
}

/** 人偶动作栏写了 3D 做不到的，程序换成做得到的（免费，不调 AI；动作不进 3D 构图图，构图不作废） */
export async function fitShotActionsAction(videoId: string, shotId: string): Promise<Result<StudioState>> {
  try {
    // 先改动作文字；要挪人（扶车把、扶车座）时构图图作废，回到草稿重存
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    if (!s) throw new Error("镜头不存在");
    if (s.stage !== "draft" && s.stage !== "comp_ok") throw new Error("首帧已出：要改动作先退回构图");
    const shape = () => JSON.stringify([s.layout?.bikeYaw ?? 0, (s.layout?.figures ?? []).map((f) => [f.pose, !!f.onProduct, f.dx, f.dy, f.yaw, f.custom ?? null])]);
    const before = shape();
    if (!fitFigureActions(s.layout, rigOf(v)).length) throw new Error("没有要改的动作");
    // 转了车头、人挪了位置、换了姿势或有人放到车上：画面变了，构图要重存（一键摆好 / 自动补齐会重截）
    if (shape() !== before) {
      s.compFile = null;
      s.stage = "draft";
    }
    saveShortVideo(v);
    refresh(v);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

function draftShot(videoId: string, shotId: string) {
  const v = load(videoId);
  const s = v.shots.find((x) => x.id === shotId);
  if (!s) throw new Error("镜头不存在");
  if (s.stage !== "draft") throw new Error("构图已确认：要改机位先在工作台点“退回构图”");
  return { v, s };
}

/** 保存机位 / 运镜；机位变了，之前截的 3D 构图作废 */
/** 3D 机位高度和「拍摄者姿势」对不上时，自动换成高度对得上的姿势（站着 / 蹲着 / 坐着…），不留给用户手改 */
function fitOp(x: ShortShot, camH: number, l?: SetLayout, outdoor = false) {
  const op = parseOp(x.operator);
  // 室外没人坐在地上拍
  if (outdoor && op.pose === "sit") x.operator = (op.pose = "crouch");
  const ok = (id: typeof op.pose) => camH >= poseOf(id).lo && camH <= poseOf(id).hi;
  const fit = OP_POSES.find((y) => ok(y.id) && !(outdoor && y.id === "sit"));
  if (ok(op.pose)) return;
  if (fit) x.operator = fit.id;
  // 哪种姿势都拿不到这个高度（比如贴地 0.35 米）：机位挪到这个姿势够得着的高度
  else if (l) l.camPos = [l.camPos[0], l.camPos[1], Math.min(poseOf(op.pose).hi, Math.max(poseOf(op.pose).lo, camH))];
}

export async function saveShortLayoutAction(videoId: string, shotId: string, layout: SetLayout | null): Promise<{ error?: string }> {
  try {
    const { v, s } = draftShot(videoId, shotId);
    const l0 = layout ? cleanLayout(layout) : null;
    if (layout && !l0) throw new Error("布景数据不完整");
    // 动作栏空着的人偶：按分镜自动填，提示词里的动作只看这一栏
    const fam = castOf(v.families, s.family ?? 1)?.members ?? [];
    const filmer = filmerId(v, s, fam);
    const cast = fam.filter((m) => !!s.hook?.selfie || m.id !== filmer).map((m) => ({ id: m.id, name: m.name, kind: memberKind(m), h: m.heightCm / 100 }));
    const l = l0 ? cameraStart(fillActions(bindFigures(l0, s.description, cast), s.description, fam), Boolean(s.hook?.selfie)) : null;
    if (l) keepActionText(l, s.layout);
    s.layout = l;
    if (l && !s.hook?.selfie) fitOp(s, l.camPos[2], l, !!shotScene(v, s)?.sc.outdoor);
    s.compFile = null;
    saveShortVideo(v);
    refresh(v);
    return {};
  } catch (e) {
    return fail(e);
  }
}

/** 按 3D 改写这一镜的文字（DeepSeek 文字调用，每次不到 $0.01）；只返回草稿，用户确认后才保存 */
/** 只读：按已保存的内容，拼出生成时会发给模型的完整提示词（免费） */
export async function promptPreviewAction(
  videoId: string,
  shotId: string,
): Promise<Result<{ frame: string; video: string }>> {
  try {
    const v = getShortVideo(videoId);
    const s = v?.shots.find((x) => x.id === shotId);
    if (!v || !s) return { error: "镜头不存在" };
    await ensureHandlebar(v.projectId);
    return { result: { frame: promptForFrame(v, s), video: promptForVideo(v, s) } };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

function promptForFrame(v: ShortVideo, s: ShortShot) {
  return s.novicePrompt?.frame || framePromptOf(v, s);
}

function promptForVideo(v: ShortVideo, s: ShortShot, reference = false) {
  return s.novicePrompt?.video || videoPromptOf(v, s, reference);
}

export async function noviceShotDraftAction(videoId: string, shotId: string, input: {
  description: string; camera: string; cast?: ShortShot["noviceCast"]; prompt?: ShortShot["novicePrompt"]; layout?: SetLayout;
}, save = false, restage = false): Promise<Result<{ layout: SetLayout | null; frame: string; video: string; items: SceneItem[] }>> {
  try {
    const { v, s } = draftShot(videoId, shotId);
    const description = input.description.trim().slice(0, 1200);
    if (!description) throw new Error("请先写这一镜要拍什么。");
    const allowed = castOf(v.families, s.family ?? 1)?.members ?? [];
    const cast = input.cast?.filter((entry, index, all) => allowed.some((m) => m.id === entry.id) && all.findIndex((m) => m.id === entry.id) === index)
      .slice(0, 4).map(({ id, action }) => ({ id, action: str(action, 200) }));
    s.description = description;
    s.camera = noviceCameraText(noviceCameraOf(input.camera));
    s.noviceCast = cast;
    if (cast) s.filmer = allowed.find((m) => memberKind(m) === "adult" && !cast.some((entry) => entry.id === m.id))?.id ?? "none";
    s.novicePrompt = input.prompt && { frame: str(input.prompt.frame, 16000), video: str(input.prompt.video, 16000) };
    if (Object.values(s.novicePrompt ?? {}).some((p) => hasChineseSpeech(p))) throw new Error(SPEECH_BLOCK);
    const place = shotScene(v, s);
    const items = place && !v.studioProductOnly ? noviceStageItems(place.ver.items, place.sh.theme, description) : [];
    if (restage) {
      const config = noviceStageConfig(v);
      s.layout = stageNoviceShot(v, s, v.shots.indexOf(s), ensureScenes(v.projectId, listShortVideos(v.projectId)), config);
    } else if (input.layout) {
      const layout = cleanLayout(input.layout);
      if (!layout) throw new Error("布景数据不完整");
      s.layout = layout;
      if (layout.move?.kind) s.camera = noviceCameraText({ ...noviceCameraOf(s.camera), move: layout.move.kind });
    }
    if (s.layout && !s.hook?.selfie) fitOp(s, s.layout.camPos[2], s.layout, !!place?.sc.outdoor);
    await ensureHandlebar(v.projectId);
    const result = { layout: s.layout, frame: promptForFrame(v, s), video: promptForVideo(v, s), items };
    if (save) {
      s.compFile = null;
      saveShortVideo(v);
      refresh(v);
    }
    return { result };
  } catch (e) { return fail(e); }
}

export async function rewriteShotAction(
  videoId: string,
  shotId: string,
  opts: { feedback?: string; draft?: Partial<Record<TextField, string>> } = {},
): Promise<Result<{ fields: Record<TextField, string>; notes: string[]; left: string[]; needs3d: string[] }>> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    if (!s) throw new Error("镜头不存在");
    if (s.stage !== "draft") throw new Error("构图已确认：要改文字先点“退回构图”");
    if (!s.layout) throw new Error("先在场地地图摆好机位");
    const me = shotScene(v, s);
    const place = me ? { name: me.sc.name, outdoor: me.sc.outdoor, sh: me.sh } : null;
    const sync = shotSync(s, place);
    const rig = rigOf(v);
    const own = promptConflicts(s, rig).map((c) => c.msg).filter((m) => !sync.issues.includes(m));
    const figs = figuresOf(s.layout).map((f) => `${f.kind}${f.onProduct ? " (riding / sitting on the product)" : ""}, ${f.action ? `action written by the user (authoritative, except where it contradicts the hand / foot contacts below: the contacts win): ${f.action}` : `no action written yet; pose preset ${f.pose}${f.custom ? ", hands and feet adjusted by hand in 3D" : ""}`}`);
    const facts = [
      me ? sceneText(me.sc, me.ver, me.sh, itemSight(s.layout)) : "",
      me ? (me.sc.outdoor ? "This location is outdoors." : "This location is indoors.") : "",
      `People in the 3D blocking (exactly these, nobody else in frame): ${figs.length ? figs.join("; ") : "none"}.`,
      layoutText(s.layout),
      blockingText(s.layout, rig),
      s.hook?.selfie ? selfieFrameText(selfieWho(v, s)) : operatorPrompt(filmerText(v, s)),
    ]
      .filter(Boolean)
      .join("\n");
    const old = Object.fromEntries(TEXT_FIELDS.map((k) => [k, s[k]])) as Record<TextField, string>;
    const feedback = String(opts.feedback ?? "").trim().slice(0, 1000);
    const draft = Object.fromEntries(TEXT_FIELDS.map((k) => [k, typeof opts.draft?.[k] === "string" ? String(opts.draft[k]).slice(0, 2000) : old[k]])) as Record<TextField, string>;
    const userRule = feedback
      ? " The user also wrote feedback in plain Chinese (userFeedback); start from currentDraft and apply it. For details the 3D cannot show (hand gestures such as pointing instead of reaching, what a hand grips or holds, facial expression, gaze, wardrobe, mood, light, small props, the motion), follow the user. For things the 3D fixes (who is in frame and how many, where each person and the product are, product orientation and pose, location, camera position and lens), do NOT apply them: every field must still state the 3D facts exactly (e.g. if the 3D puts the adult to the right of the product, the text says right even when the user asked for left), and add one short Simplified Chinese line to needs3d per such request, saying what to change in the 3D. Also add one notes line per request you actually applied; requests you could not apply go only to needs3d."
      : "";
    const { data } = await chatJson({
      system: "You keep one shot of a TikTok-style product video in sync with its 3D blocking. The 3D facts are the truth: location, people, camera lens and height, product orientation and the person filming. Check EVERY sentence of every field against the 3D facts: who is in frame, where each person and the product sit in the frame (left / center / right, near / far), poses and actions, product orientation and pose, location, background and holiday decorations, camera. The listed changes and conflicts come from a simple keyword check and are often incomplete, so also fix sentences that were not listed. A 3D pose name only describes the body position: never invent props or intentions from it (a reaching hand is not handing something over). Mention background or holiday decorations only if the location facts list them. Rewrite whatever does not match; keep all continuity details (same people, wardrobe, props, product details), the casual phone-footage style and roughly the same length. Call family members by their names exactly as spelled in the 3D people list, never swap one name for another, never 'a small child' or 'a woman'. Keep the story beat: the emotion and reaction of the shot (surprise, laughing, excitement) stay in description, framePrompt (expression) and motionPrompt; never flatten the shot into people just standing and looking. Never write film grain, cinematic, bokeh or shallow depth of field: it is an ordinary phone video with everything in focus. Never add a person who is not in the 3D people list; if the text mentions someone who is not there, remove them and make clear the remaining people are the only ones in frame. The person filming holds the phone and is never the subject: never call it a selfie (no 'selfie', no 自拍). Never mention the 3D blocking itself (no mannequins, gray boxes or markers). Keep the camera field consistent with the lens and camera height. Where people are and what they do come only from the 3D facts (positions plus each person's written action); the image prompt adds those automatically. So framePrompt holds only what the 3D cannot carry: wardrobe, facial expression and gaze, light, mood and small details of the people and the product; it must not describe positions, left / right, distances, poses, hand or body actions, camera or background layout. description and motionPrompt may describe actions, but only as the 3D facts give them. If a person has no written action, describe them only by the pose preset and add a needs3d line asking the user to write that person's action in the 3D figure's 动作 field (e.g. '人偶1·小孩：在 3D 的「动作」栏写这个人在做什么'). Fields description, camera and productNote are in Simplified Chinese; framePrompt and motionPrompt are in English. Output json: {\"description\":\"\",\"camera\":\"\",\"productNote\":\"\",\"framePrompt\":\"\",\"motionPrompt\":\"\",\"notes\":[\"one short Simplified Chinese line per change\"],\"needs3d\":[]}" + userRule + (feedback ? " This overrides the rule above for body and hand actions: what a person does with their body or hands (pointing, gripping the handlebars, waving, holding something) belongs only in that person's 3D 动作 field. If the feedback asks for an action that differs from that person's written action in the 3D facts, do not write it into any field; add a needs3d line such as '人偶2·大人 的「动作」栏改成：……'." : ""),
      user: JSON.stringify(feedback ? { facts3d: facts, changedSinceWritten: sync.changes, conflicts: [...sync.issues, ...own], shot: old, currentDraft: draft, userFeedback: feedback } : { facts3d: facts, changedSinceWritten: sync.changes, conflicts: [...sync.issues, ...own], shot: old }),
      maxTokens: 3000,
      thinking: !!feedback,
      timeoutMs: 180_000,
    });
    const d = (data ?? {}) as Record<string, unknown>;
    const lim: Record<TextField, number> = { description: 600, camera: 200, productNote: 300, framePrompt: 2000, motionPrompt: 1000 };
    const fields = Object.fromEntries(
      TEXT_FIELDS.map((k) => {
        const x = d[k];
        return [k, typeof x === "string" && x.trim() ? x.trim().slice(0, lim[k]) : draft[k]];
      }),
    ) as Record<TextField, string>;
    const list = (x: unknown) => (Array.isArray(x) ? x.filter((y): y is string => typeof y === "string" && !!y.trim()).slice(0, 8) : []);
    const next = { ...s, ...fields };
    return { result: { fields, notes: list(d.notes), left: [...new Set([...shotChecks(next, basisOf(next, place)), ...promptConflicts(next, rig).filter((c) => c.fix === "text").map((c) => c.msg)])], needs3d: [...new Set([...list(d.needs3d), ...promptConflicts(next, rig).filter((c) => c.fix === "3d").map((c) => c.msg)])] } };
  } catch (e) {
    return fail(e);
  }
}

/** 一镜的文字同步状态（场地地图页用，免费） */
export async function shotSyncAction(videoId: string, shotId: string): Promise<Result<{ sync: ShotSync; draft: boolean; texts: Record<TextField, string> }>> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    if (!s) throw new Error("镜头不存在");
    return { result: { sync: fullSync(v, s), draft: s.stage === "draft", texts: Object.fromEntries(TEXT_FIELDS.map((k) => [k, s[k]])) as Record<TextField, string> } };
  } catch (e) {
    return fail(e);
  }
}

/** 采用改写后的文字（只改这几个文字字段，并重新记下对应的 3D） */
export async function applyShotTextAction(videoId: string, shotId: string, fields: Partial<Record<TextField, string>>): Promise<{ error?: string }> {
  try {
    const { v, s } = draftShot(videoId, shotId);
    const lim: Record<TextField, number> = { description: 600, camera: 200, productNote: 300, framePrompt: 2000, motionPrompt: 1000 };
    for (const k of TEXT_FIELDS) {
      const x = fields[k];
      if (typeof x === "string" && x.trim()) s[k] = x.trim().slice(0, lim[k]);
    }
    s.textBasis = basisOf(s, placeOf(v, s));
    saveShortVideo(v);
    refresh(v);
    return {};
  } catch (e) {
    return fail(e);
  }
}

/** 只改运动提示词：只影响视频，首帧和构图都不动（已采用的要先退回返工） */
export async function setMotionPromptAction(videoId: string, shotId: string, text: string): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    if (!s) throw new Error("镜头不存在");
    if (s.stage === "accepted") throw new Error("已采用的镜头请先退回返工");
    if (!text.trim()) throw new Error("运动提示词是空的");
    s.motionPrompt = text.trim().slice(0, 1000);
    saveShortVideo(v);
    refresh(v);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

/** 拍摄者机位姿势 */
export async function setShotOperatorAction(videoId: string, shotId: string, operator: string): Promise<{ error?: string }> {
  try {
    const { v, s } = draftShot(videoId, shotId);
    s.operator = normalizeOperator(operator);
    saveShortVideo(v);
    refresh(v);
    return {};
  } catch (e) {
    return fail(e);
  }
}

/** 保存 3D 构图（摄影机画面截图，PNG data URL） */
export async function saveShortCompAction(videoId: string, shotId: string, dataUrl: string): Promise<{ error?: string }> {
  try {
    const { v, s } = draftShot(videoId, shotId);
    if (!s.layout) throw new Error("先保存机位");
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    const bytes = m ? Buffer.from(m[1], "base64") : null;
    if (!bytes || bytes.length < 1000 || bytes.length > 12 * 1024 * 1024) throw new Error("构图图片无效");
    if (await blankPng(bytes)) throw new Error("构图图是空白的（浏览器的 3D 没画出来），刷新页面再保存");
    const name = `comp-offcamera-${s.id}-${Date.now()}.png`;
    putFile(storageKey(v.projectId, "shorts", v.id, name), bytes);
    s.compFile = name;
    saveShortVideo(v);
    refresh(v);
    return {};
  } catch (e) {
    return fail(e);
  }
}

/** 用户在审批框点了“批准并生成”：再查一遍所有关口，金额必须与审批时一致 */
/** 后台跑：渲染 / 上传参考图 → 提交 → 等结果；页面不用一直等，进度从 state().running 轮询 */
/** 只重画车把：原首帧裁出车把那一块放大，连同遮罩和车把实物裁图发给 FLUX Kontext；_patch 只留在本地，提交时去掉 */
async function barPatchInput(p: Prepared): Promise<Record<string, unknown>> {
  const pt = p.patch!;
  const base = getJob(pt.base);
  const file = base ? jobFilePath(base) : null;
  const ref = handlebarRef(p.v.projectId);
  if (!file || !fs.existsSync(file) || !ref || !fs.existsSync(ref.file)) throw new Error("原首帧或车把裁图不见了，这次没花钱");
  const crop = await sharp(file).extract(pt.box).resize(pt.size.width, pt.size.height, { fit: "fill", kernel: "lanczos3" }).png().toBuffer();
  const [image_url, mask_url, reference_image_url] = [
    await uploadToFalHost(crop, "image/png", "bar-crop.png"),
    await uploadToFalHost(await barMaskPng(pt.plan), "image/png", "bar-mask.png"),
    await uploadToFalHost(fs.readFileSync(ref.file), "image/png", "handlebar.png"),
  ];
  return { prompt: p.prompt, image_url, mask_url, reference_image_url, num_images: 1, output_format: "png", enable_safety_checker: true, _patch: { base: pt.base, box: pt.box, mask: pt.mask } };
}

const sendable = (i: Record<string, unknown>) => Object.fromEntries(Object.entries(i).filter(([k]) => !k.startsWith("_")));

async function runInBackground(key: string, videoId: string, shotId: string, kind: JobKind, p: Prepared, reason: string) {
  try {
    const sent: SentRef[] = [];
      const input: Record<string, unknown> = p.referenceInput ?? (p.patch
        ? await barPatchInput(p)
        : kind === "video"
          ? await (async () => {
              const f = getJob(p.s.frameJobId!);
              const fp = f && jobFilePath(f);
              if (!f || !fp || !fs.existsSync(fp)) throw new Error("首帧文件不存在");
              const audio = shotSound(p.v, p.s);
              if (shotHasPeople(p.s)) return { prompt: p.prompt, image_url: await uploadFile(fs.readFileSync(fp), f.outputMime ?? "image/png"), duration: p.seconds, resolution: p.v.resolution, generate_audio: audio };
              const a: ArkVideoInput = { prompt: p.prompt, first_frame_file: fp, first_frame_mime: f.outputMime ?? "image/png", duration: p.seconds, resolution: p.v.resolution, generate_audio: audio };
              return { ...a };
            })()
          : kind === "scene"
            ? await (async () => {
                const sc = sceneComp(p.v, p.s);
                return { prompt: p.prompt, ...(sc ? { image_urls: [await uploadFile(fs.readFileSync(sc), "image/png")] } : {}), quality: "high", resolution: "2k", aspect_ratio: "9:16", enhance_prompt: false };
              })()
            : await (async () => {
                const refs = await frameRefs(p.v, p.s, sent);
                if (!refs.length) throw new Error("没有参考图：先在 3D 里点「保存」");
                return frameModelOf(p.s).id === "sunburst"
                  ? { prompt: p.prompt, image_urls: refs, quality: "high", resolution: "2k", aspect_ratio: "9:16", enhance_prompt: false }
                  : { prompt: p.prompt, image_urls: refs, image_size: { width: 1440, height: 2560 }, num_images: 1, enable_safety_checker: true };
              })());
      const job = insertJob({
        projectId: p.v.projectId,
        videoId,
        shotId,
        kind,
        model: p.quote.model,
        input,
        paramsHash: p.hash,
        seconds: p.seconds,
        estUsd: p.quote.costUsd,
        reason: migrateSpokenQuotes(rewriteFilmerVoice(reason, undefined, true)).trim().slice(0, 400),
      });
    if (sent.length) logAction(null, { action: "参考图存档", projectId: p.v.projectId, videoId, shotId, refId: job.id, model: job.model, detail: `发给供应商的参考图 ${sent.length} 张（存在 sent-refs/）：${sent.map((r) => `${r.name}=${r.sha256.slice(0, 16)}`).join("，")}` });
    runs.set(key, { ...runs.get(key)!, step: "gen", jobId: job.id });
    await drive(job);
    runs.delete(key);
  } catch (e) {
    console.error("[runJob]", kind, shotId, e instanceof Error ? e.message : e);
    const r = runs.get(key);
    runs.set(key, { kind, startedAt: r?.startedAt ?? Date.now(), step: r?.step ?? "prep", jobId: r?.jobId, error: e instanceof Error ? e.message : String(e) });
    void autopilotTick(videoId);
  } finally {
    try {
      refresh(p.v);
    } catch {
      /* 后台没有请求上下文时 revalidate 可能报错，页面靠轮询更新 */
    }
  }
}

export async function runJobAction(
  videoId: string,
  shotId: string,
  kind: JobKind,
  seconds: number,
  reason: string,
  overLimit: boolean,
  approvedUsd: number,
  fix: "" | "bar" = "",
  useReferenceVideo = false,
): Promise<Result<StudioState>> {
  try {
    const verifyQuote = async () => {
      const p = await prepare(videoId, shotId, kind, seconds, reason, overLimit, fix, useReferenceVideo);
      if (!approvedPriceMatches(approvedUsd, p.quote.approvalUsd))
        throw new Error("价格变了，请重新审批");
      if (p.quote.blocked.length) throw new Error(p.quote.blocked[0]);
      return p;
    };
    // 花钱前先对账剧本（K3 约 $0.03）：剧本改过就重查；这一镜还有问题就拦住。没配 K3 Key 就跳过
    if ((kind === "frame" || kind === "video") && brainKey()) {
      // 对账要 1–3 分钟：放后台跑，跑完自动接着出图；不让一个请求挂太久（外网隧道约 100 秒就断，页面会报错）
      if (storyStale(load(videoId))) {
        const { key, info, afterCheckUsd } = await withVideoLock(videoId, async () => {
          const p = await verifyQuote();
          if (!p.quote.storyCheckUsd) throw new Error("剧本检查状态变了，请重新审批");
          if (reservedOf(videoId).length) throw new Error("还有镜头在生成，请等它完成再检查整条剧本");
          const key = runKey(videoId, shotId);
          const info = { kind, startedAt: Date.now(), step: "prep" as const, story: true, usd: approvedUsd };
          runs.set(key, info);
          return { key, info, afterCheckUsd: p.quote.approvalUsd - p.quote.storyCheckUsd };
        });
        void (async () => {
          try {
            await runStoryCheck(videoId);
          } catch (e) {
            runs.set(key, { ...info, error: `剧本对账没跑成（${e instanceof Error ? e.message : "未知错误"}），出图的钱没花（对账已花的几美分照常记账），稍后再点` });
            void autopilotTick(videoId);
            return;
          }
          if (runs.get(key) === info) runs.delete(key);
          const r = await runJobAction(videoId, shotId, kind, seconds, reason, overLimit, afterCheckUsd, fix, useReferenceVideo);
          if (r.error) {
            runs.set(key, { ...info, error: r.error });
            void autopilotTick(videoId);
          }
        })();
        return { result: state(videoId) };
      }
      const b = storyBlock(load(videoId), shotId, kind);
      if (b) throw new Error(b);
    }
    const { p, key, approval } = await withVideoLock(videoId, async () => {
      const p = await verifyQuote();
      if (p.quote.storyCheckUsd) throw new Error("剧本有变动，请重新审批");
      if (kind !== "scene" && brainKey()) {
        const block = storyBlock(p.v, shotId, kind);
        if (block) throw new Error(block);
      }
      const key = runKey(videoId, shotId);
      const cur = runs.get(key);
      if (cur && !cur.error) throw new Error("这一镜正在生成，等它完成");
      const approval = overLimit ? gateOverLimit(videoId, shotId, kind, p.quote.costUsd) : "";
      runs.set(key, { kind, startedAt: Date.now(), step: "prep", usd: p.quote.costUsd });
      return { p, key, approval };
    });
    await auditSubmit(p.v, p.s, kind, p.quote.costUsd, p.quote.model, reason, approval);
    void runInBackground(key, videoId, shotId, kind, p, reason);
    return { result: state(videoId) };
  } catch (e) {
    console.error("[runJob]", kind, shotId, e instanceof Error ? e.message : e);
    return { ...fail(e), result: getShortVideo(videoId) ? state(videoId) : undefined };
  }
}

const storyPlace = (v: ShortVideo, s: ShortShot) => {
  const sc = shotScene(v, s)?.sc;
  return sc ? `${sc.name}${sc.description.trim() ? ` — ${sc.description.trim()}` : ""}` : "";
};

/** 剧本对账要对照的东西：产品资料、绑定的家庭、节日、每一镜的文字 */
function storyInput(v: ShortVideo, all = false) {
  const th = videoTheme(v);
  const fams = Object.values(v.families ?? {}).flatMap((id) => {
    const f = getFamily(id);
    return f ? [{ family: f.name, about: f.about.en, members: f.members.map((m) => memberText(m, th.theme)) }] : [];
  });
  return {
    productFacts: productText(v.projectId),
    families: fams.length ? fams : "no family bound: people are free, but must stay the same across all shots",
    theme: th.theme === "none" ? "none (no holiday or occasion at all)" : th.theme === "custom" ? th.themeText || "custom" : findTheme(th.theme).label,
    shots: v.shots.map((s) => ({ shotId: s.id, label: storyLabel(v, s), editable: all || s.stage === "draft" ? true : s.stage === "accepted" ? false : "caption", selfie: !!s.hook?.selfie, filmer: s.hook?.selfie ? "" : filmerText(v, s), beat: s.beat, place: storyPlace(v, s), ...Object.fromEntries(STORY_FIELDS.map((k) => [k, s[k] ?? ""])) })),
  };
}

const STORY_SYSTEM = [
  "You check the script of a TikTok-style product video before any image or video is paid for. caption is on-screen English text; description, camera, productNote, framePrompt and motionPrompt drive the image and video generation.",
  "Compare EVERY shot against:",
  "1. feature: productFacts are the only true facts about the product. Any part, feature or function not in productFacts is invented (for example a parent push handle, an adjustable or sliding seat, lights, music, a canopy, folding) and must be flagged.",
  "2. negative: text that shows or says the product failing or falling short (the child cannot reach the pedals, it tips over, it breaks, it is hard to assemble). A small conflict must come from the situation or the child, never from the product.",
  "3. holiday: the video's theme. Any other holiday or occasion (for example Father's Day in a Boxing Day video, or any holiday when theme is none) is a mismatch. Negated mentions such as 'no Christmas tree' are fine.",
  `4. people: when a family is bound, people must match those members. Flag any on-screen camera operator action as a people issue and fix it in the rewrite. ${FILMER_VOICE_RULE}`,
  "5. continuity: openings (labels starting with 开头) and body shots must show the same people, the same place and the same time of day. A selfie opening (selfie=true) is filmed somewhere else on purpose (for example in a car): do not flag its place or light.",
  "place is the real 3D set each shot is filmed in. For place problems, flag the shot whose text names a different place than its own place (that text is wrong), never a shot whose text matches its place.",
  `Flag Chinese spoken words as a people issue (not Chinese descriptions); fix only the quoted speech, preserving meaning. ${SPOKEN_LANGUAGE_RULE}`,
  "Flag only real problems from these 5 kinds, not style or wording taste. quote = the exact words from the shot. why = one short sentence in plain Simplified Chinese for a non-technical user.",
  "editable says what you may rewrite: true = every field; \"caption\" = only caption (its picture is already being made, so return only caption for that shot); false = nothing.",
  "For every shot with editable true or \"caption\" that has a problem you can fix within what it may rewrite, return a corrected version that fixes every problem while keeping its beat, length, camera and role in the story. Use only features in productFacts. Keep the language of each field (caption in English, the others as they are).",
  "In each rewrite, changes lists every fix: quote = the exact old words, now = the new words that replace them.",
  'Return JSON only: {"issues":[{"shotId","kind","quote","why"}],"rewrites":[{"shotId","caption","description","camera","productNote","framePrompt","motionPrompt","changes":[{"quote","now"}]}]}. No problems = empty arrays.',
].join("\n");

/** 剧本对账：K3 查一遍，能改的镜头自动改写后再查，最多改 2 次；结果存在视频上，花费记账。
 *  all=true（一键改掉）：已采用的镜头也改文字，已出的首帧和视频不动 */
async function runStoryCheck(videoId: string, all = false) {
  let v = load(videoId);
  const fixed: string[] = [];
  const fixes: StoryFix[] = [];
  let usd = 0;
  let issues: ReturnType<typeof parseStoryIssues> = [];
  try {
    const sceneFixes = unifyVideoScenes(v);
    if (sceneFixes.length) {
      fixed.push(...sceneFixes);
      saveShortVideo(v);
      v = load(videoId);
    }
    for (let round = 0; ; round++) {
      const { message, usage } = await kimiChat({ messages: [{ role: "system", content: STORY_SYSTEM }, { role: "user", content: JSON.stringify(storyInput(v, all)) }], effort: "low", json: true, maxTokens: 12_000, timeoutMs: 300_000 });
      usd += usage.usd;
      const d = (parseJson(message.content) ?? {}) as { issues?: unknown; rewrites?: unknown };
      issues = dropIgnored(parseStoryIssues(d.issues, v), v.storyIgnore);
      const rw = storyRewrites(d.rewrites, v, issues, all);
      if (!issues.length || !rw.length || round >= 2) break;
      const caps = await ensureEnglish(rw.map((r) => r.fields.caption ?? v.shots.find((s) => s.id === r.shotId)!.caption), billOf(v, ""));
      rw.forEach((r, k) => {
        const s = v.shots.find((x) => x.id === r.shotId)!;
        Object.assign(s, r.fields, { caption: caps[k] });
        s.textBasis = basisOf(s, placeOf(v, s));
        const mine = issues.filter((i) => i.shotId === s.id);
        fixed.push(`${storyLabel(v, s)} 已自动重写：${mine.map((i) => i.why).join("；")}`);
        for (const i of mine) {
          const c = r.changes.find((x) => x.quote && (x.quote.includes(i.quote) || i.quote.includes(x.quote))) ?? r.changes[mine.indexOf(i)];
          for (const f of fixes) if (f.shotId === s.id && f.quote === i.quote) f.now = c?.now ?? f.now;
          if (!fixes.some((f) => f.shotId === s.id && f.quote === i.quote)) fixes.push({ shotId: s.id, why: i.why, quote: i.quote, now: c?.now ?? "", ok: false });
        }
      });
      saveShortVideo(v);
      v = load(videoId);
    }
    for (const f of fixes) f.ok = !issues.some((i) => i.shotId === f.shotId);
    v.storyCheck = { hash: storyHash(v), at: new Date().toISOString(), pass: !issues.length, issues, fixed, fixes, usd: Math.round(usd * 10000) / 10000 };
  } catch (e) {
    v = load(videoId);
    v.storyCheck = { hash: storyHash(v), at: new Date().toISOString(), pass: false, issues: [], fixed, fixes, usd: Math.round(usd * 10000) / 10000, error: e instanceof Error ? e.message : "未知错误" };
    throw e;
  } finally {
    saveShortVideo(v);
    if (usd > 0) addLedgerEntry({ projectId: v.projectId, videoId: v.id, shotCode: `${v.title} / 剧本`, kind: "check", model: "kimi-k3.1-pro", usd: Math.round(usd * 10000) / 10000, note: "短视频 · 剧本对账（K3）" });
    refresh(v);
  }
}

/** 剧本对账里这一条「不用管」：不拦首帧和导出，以后 K3 再报也跳过（免费） */
export async function storyIgnoreAction(videoId: string, shotId: string, kind: StoryIssueKind, quote: string): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const key = storyKey({ shotId, kind, quote });
    v.storyIgnore = [...new Set([...(v.storyIgnore ?? []), key])];
    if (v.storyCheck) {
      v.storyCheck.issues = dropIgnored(v.storyCheck.issues, v.storyIgnore);
      v.storyCheck.pass = !v.storyCheck.issues.length && !v.storyCheck.error;
      v.storyCheck.fixes = v.storyCheck.fixes?.map((f) => (f.shotId === shotId ? { ...f, ok: !v.storyCheck!.issues.some((i) => i.shotId === shotId) } : f));
    }
    saveShortVideo(v);
    refresh(v);
    return { result: state(videoId) };
  } catch (e) {
    return { ...fail(e), result: getShortVideo(videoId) ? state(videoId) : undefined };
  }
}

export async function storyCheckAction(videoId: string, all: boolean, approvedUsd: number): Promise<Result<StudioState>> {
  try {
    if (!approvedPriceMatches(approvedUsd, STORY_CHECK_USD)) throw new Error("先确认剧本检查费用");
    const overTrial = trialBlock(STORY_CHECK_USD);
    if (overTrial) throw new Error(overTrial);
    await runStoryCheck(videoId, all);
    return { result: state(videoId) };
  } catch (e) {
    return { ...fail(e), result: getShortVideo(videoId) ? state(videoId) : undefined };
  }
}

/** 点「开始做」或「继续」前：剧本没查过或有对不上，先让 K3 自动查并改（草稿全改、在做的只改字幕、自动统一场地）；改不掉的留给批准框 */
export async function autoStoryFixAction(videoId: string, approvedUsd: number): Promise<Result<{ state: StudioState; note: string }>> {
  try {
    const v = load(videoId);
    if (v.autopilot?.status === "running") return { result: { state: state(videoId), note: "" } };
    if (!storyNeedsAutoFix(v)) return { result: { state: state(videoId), note: "" } };
    if (!approvedPriceMatches(approvedUsd, STORY_CHECK_USD)) throw new Error("先确认剧本检查费用");
    const overTrial = trialBlock(STORY_CHECK_USD);
    if (overTrial) throw new Error(overTrial);
    await runStoryCheck(videoId, false);
    const v2 = load(videoId);
    const note = v2.storyCheck?.fixed?.length ? `已自动改好：${v2.storyCheck.fixed.join("；")}` : "";
    return { result: { state: state(videoId), note } };
  } catch (e) {
    return { ...fail(e), result: getShortVideo(videoId) ? { state: state(videoId), note: "" } : undefined };
  }
}

/** 生成中轮询用（免费，只读） */
export async function studioStateAction(videoId: string): Promise<StudioState | null> {
  const v = getShortVideo(videoId);
  if (!v) return null;
  if (v.autopilot?.status === "running") void autopilotTick(videoId);
  return state(videoId);
}

/** 用户看过失败原因后清掉 */
export async function clearRunErrorAction(videoId: string, shotId: string): Promise<StudioState | null> {
  const k = runKey(videoId, shotId);
  if (runs.get(k)?.error) runs.delete(k);
  return getShortVideo(videoId) ? state(videoId) : null;
}

/** 查不清 / 等不到的任务由用户了结：charged = 按估价记账（放弃等待）；否则记成失败不收费（用户在控制台确认过没扣费） */
export async function settleJobAction(jobId: string, charged: boolean): Promise<Result<StudioState>> {
  const j = getJob(jobId);
  if (!j) return { error: "任务不存在" };
  if (!["unknown", "submitting", "submitted"].includes(j.status)) return { error: "这个任务已经有结果了" };
  if (!charged && j.status !== "unknown") return { error: "已经提交成功的任务会扣费，只能放弃并按已扣费记账" };
  runs.delete(runKey(j.videoId, j.shotId));
  updateJob(j.id, charged ? { status: "abandoned", error: `已放弃等待，按已扣费 $${j.estUsd.toFixed(2)} 记账` } : { status: "failed", error: "你在控制台确认过没扣费，记成不收费" });
  return { result: state(j.videoId) };
}

/** 断线 / 超时后只能续等：submitting 用原幂等键重提（供应商不会重复扣费），submitted 只查状态 */
export async function resumeJobAction(jobId: string): Promise<Result<StudioState>> {
  const j = getJob(jobId);
  if (!j) return { error: "任务不存在" };
  const key = runKey(j.videoId, j.shotId);
  const cur = runs.get(key);
  if (cur && !cur.error) return { result: state(j.videoId) };
  if (j.status === "unknown" && !j.requestId && isArkModel(j.model)) {
    const found = await arkFindTask(Math.floor(Date.parse(j.createdAt) / 1000) - 5);
    if (found === "none") {
      updateJob(j.id, { status: "failed", error: "查清了：方舟没收到这次提交，不收费，可以重做" });
      return { result: state(j.videoId) };
    }
    if (!found) return { error: "还是查不清：到方舟控制台的任务列表，看这次提交的时间有没有新任务。有就点「放弃，按已扣费记账」，没有就点「确认没扣费」" };
    updateJob(j.id, { status: "submitted", requestId: found });
    j.status = "submitted";
    j.requestId = found;
  }
  if (j.status === "submitting" || j.status === "submitted") {
    // 后台接着等，马上返回：页面靠轮询更新，不会卡住其他按钮
    runs.set(key, { kind: j.kind, startedAt: Date.now(), step: "gen", jobId });
    void drive(j)
      .then(() => void runs.delete(key))
      .catch((e) => {
        runs.set(key, { kind: j.kind, startedAt: Date.now(), step: "gen", jobId, error: e instanceof Error ? e.message : String(e) });
        void autopilotTick(j.videoId);
      });
  } else if (cur?.error) runs.delete(key);
  return { result: state(j.videoId) };
}

async function drive(job: JobRecord): Promise<void> {
  let requestId = job.requestId;
  if (!requestId) {
    if (job.kind === "video" && (typeof job.input.prompt !== "string" || !job.input.prompt.includes(SPOKEN_LANGUAGE_RULE) || hasChineseSpeech(job.input.prompt))) {
      updateJob(job.id, { status: "failed", error: SPEECH_BLOCK });
      throw new Error(SPEECH_BLOCK);
    }
    let req;
    try {
      req = isArkModel(job.model)
        ? await arkSubmitVideo(job.model, job.input as unknown as ArkVideoInput)
        : isFalModel(job.model)
          ? await falSubmitImage(job.model, sendable(job.input))
          : await submit(job.model, sendable(job.input), job.idempotencyKey);
    } catch (e) {
      // 供应商明确拒绝（4xx）：没有扣费，任务作废；网络错误：保持 submitting，下次用同一个幂等键续提
      if (e instanceof HiggsfieldError && e.status && e.status < 500) {
        updateJob(job.id, { status: "failed", error: e.message });
      } else if (isArkModel(job.model)) {
        // 方舟没有幂等键：重提可能重复扣费，所以不续提，让用户先去方舟控制台确认
        updateJob(job.id, { status: "unknown", error: `提交时网络断了，不知道方舟有没有收到，可能已扣 $${job.estUsd.toFixed(2)}。为了不重复扣费，先点「重新查一次」` });
      } else if (isFalModel(job.model)) {
        // fal 没有幂等键：不续提，记失败；万一 fal 收到了，最多多扣一张首帧的钱
        updateJob(job.id, { status: "failed", error: `提交时网络断了：可以重做；fal 万一收到了，最多扣 $${job.estUsd.toFixed(2)}` });
      }
      throw e;
    }
    requestId = req.request_id;
    updateJob(job.id, { status: "submitted", requestId });
  }
  // Higgsfield 排队时常超过 10 分钟：后台多等一会儿，免得用户以为失败了
  const end = Date.now() + 30 * 60_000;
  let delay = 4000;
  for (;;) {
    let r: HfRequest & { tokens?: number };
    try {
      r = isArkModel(job.model) ? await arkGetTask(requestId) : isFalModel(job.model) ? await falGetImage(job.model, requestId) : await getStatus(requestId);
    } catch (e) {
      // 查进度时网络抖动/供应商 5xx：任务已提交，不重提，继续等
      const transient = e instanceof HiggsfieldError && (!e.status || e.status >= 500);
      if (e instanceof HiggsfieldError && e.status === 404) {
        updateJob(job.id, { status: "unknown", error: "供应商那边找不到这个任务（可能超过保留期被删了）：到控制台确认有没有扣费，再点「确认没扣费」或「放弃，按已扣费记账」" });
        throw e;
      }
      if (e instanceof HiggsfieldError && (e.status === 401 || e.status === 402 || e.status === 403))
        throw new HiggsfieldError("Key 失效或账号余额不足，任务可能还在生成：去左边「设置」换 Key 或充值后，点「继续等待」，不会重复扣费", e.status);
      if (!transient || Date.now() > end) throw e;
      await new Promise((res) => setTimeout(res, delay));
      delay = Math.min(15_000, Math.round(delay * 1.4));
      continue;
    }
    if (r.status === "completed") {
      const url = job.kind === "video" ? r.video?.url : r.images?.[0]?.url;
      if (!url) throw new HiggsfieldError("供应商没有返回文件，可稍后点“继续等待”");
      const res = await fetch(url).catch(() => {
        throw new HiggsfieldError("下载结果时网络中断，可稍后点“继续等待”，不会重复扣费");
      });
      if (!res.ok) throw new HiggsfieldError(`下载结果失败（HTTP ${res.status}），可稍后点“继续等待”`);
      let bytes = Buffer.from(await res.arrayBuffer());
      const patch = job.kind === "frame" ? (job.input as unknown as { _patch?: { base: string; box: PatchBox; mask?: MaskRect } })._patch : undefined;
      if (patch) {
        const b = getJob(patch.base);
        const bf = b ? jobFilePath(b) : null;
        if (!bf || !fs.existsSync(bf)) throw new HiggsfieldError("原首帧不见了，车把贴不回去：去回收站恢复原首帧，再点“继续等待”，不会重复扣费");
        bytes = Buffer.from(await pasteBarPatch(fs.readFileSync(bf), bytes, patch.box, patch.mask));
      }
      const mime = patch ? "image/png" : res.headers.get("content-type")?.split(";")[0] || (job.kind === "video" ? "video/mp4" : "image/png");
      const ext = job.kind === "video" ? "mp4" : mime === "image/jpeg" ? "jpg" : mime === "image/webp" ? "webp" : "png";
      // 两个等待同时拿到结果时只记一次（从这里到 updateJob 都是同步的）
      if (getJob(job.id)?.status === "completed") return;
      saveJobOutput(job, bytes, ext, mime);
      const usd = isArkModel(job.model) && r.tokens ? Math.round(arkUsd(r.tokens) * 10000) / 10000 : job.estUsd;
      updateJob(job.id, { status: "completed", actualUsd: usd, error: null });
      auditJobEnd({ ...job, requestId }, true, usd);
      const v = getShortVideo(job.videoId);
      const s = v?.shots.find((x) => x.id === job.shotId);
      if (v && s && job.kind === "scene") {
        const me = shotScene(v, s);
        if (me) {
          me.ver.refJobId = job.id;
          delete me.ver.refFromV;
          me.ver.refCam = sceneComp(v, s) && s.layout ? { camPos: s.layout.camPos, lookAt: s.layout.lookAt } : null;
          saveScene(me.sc);
        }
        addLedgerEntry({ projectId: job.projectId, shotCode: `${v.title} / 场地参考`, kind: "first_frame", model: job.model, usd, note: `短视频 · 场地空场景参考图${me ? ` · ${me.sc.name} v${me.ver.v}` : ""}` });
      } else if (v && s) {
        trashReplaced(v, s, job);
        if (job.kind === "frame") {
          s.frameJobId = job.id;
          s.stage = "frame_ready";
          s.frameCheck = undefined;
        } else {
          s.videoJobId = job.id;
          s.stage = "video_ready";
          if (s.videoCheck?.before) Object.assign(s, s.videoCheck.before);
          s.videoCheck = undefined;
        }
        saveShortVideo(v);
        addLedgerEntry({
          projectId: job.projectId,
          shotCode: `${v.title} / ${v.shots.indexOf(s) + 1}`,
          kind: job.kind === "video" ? "video" : "first_frame",
          model: job.model,
          usd,
          note: `短视频${job.reason ? ` · 重做原因：${job.reason}` : ""}`,
        });
      }
      if (!isArkModel(job.model) && !isFalModel(job.model)) await deleteRequest(requestId).catch(() => undefined);
      if (v && s && job.kind === "frame") await runFrameCheck(v.id, s.id, job.id, bytes);
      if (v && s && job.kind === "video") await runVideoCheck(v.id, s.id, job.id, bytes);
      if (v && s && job.kind === "video") await runLogoLock(v.id, s.id, job.id).catch(() => undefined);
      runs.delete(runKey(job.videoId, job.shotId));
      void autopilotTick(job.videoId);
      return;
    }
    if (r.status === "failed" || r.status === "nsfw" || r.status === "canceled") {
      updateJob(job.id, { status: "failed", actualUsd: 0, error: r.status === "nsfw" ? "内容被审核拦截（不收费）" : `生成失败（不收费）${r.error ? `：${r.error}` : ""}` });
      auditJobEnd(job, false, 0, r.status === "nsfw" ? "内容被审核拦截" : (r.error ?? "生成失败"));
      throw new HiggsfieldError(r.status === "nsfw" ? "内容被审核拦截（不收费），请调整画面描述" : "生成失败（不收费），可调整后重试");
    }
    if (Date.now() > end) throw new HiggsfieldError("还在生成中，任务已保存；稍后点“继续等待”，不会重复扣费");
    await new Promise((res) => setTimeout(res, delay));
    delay = Math.min(15_000, Math.round(delay * 1.4));
  }
}

/** 导出：每个勾选的开头各出一条「开头 + 正文」；第一条同时存成 final.mp4 */
export async function renderShortAction(videoId: string, preview = false, focusId?: string | null): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const hooks = hooksOf(v);
    const picked = (v.exportHooks?.length ? hooks.filter((h) => v.exportHooks!.includes(h.id)) : hooks.slice(0, 1));
    const notReady = picked.filter((h) => hookParts(v, h).some((p) => p.stage !== "accepted"));
    const badCap = picked.flatMap((h) => captionIssues(h).map((m) => `「${h.hook?.name}」${m}`));
    if (badCap.length) throw new Error(badCap.join("；"));
    if (preview) {
      // 预览先看用户正在看的那个开头，没打开开头才用勾选里第一个做好的
      const ready = (x: ShortShot) => hookParts(v, x).every((p) => p.stage === "accepted");
      const open = focusId ? hooks.find((x) => ready(x) && hookParts(v, x).some((p) => p.id === focusId)) : undefined;
      const h = open ?? picked.find((x) => !notReady.includes(x));
      await renderShort(v, previewPath(v), h?.id);
      return { result: state(videoId) };
    }
    const formalErr = formalExportError(
      exportReport(v, getAdFacts(v.projectId), (s) => {
        const j = s.videoJobId ? getJob(s.videoJobId) : null;
        const f = j && jobFilePath(j);
        return !!f && fs.existsSync(f);
      }),
    );
    if (formalErr) throw new Error(formalErr);
    if (notReady.length) throw new Error(`这些开头还没采用：${notReady.map((h) => h.hook?.name).join("、")}`);
    const gap = missingBody(v);
    if (gap.length) throw new Error(`正文还有镜头没采用：${gap.join("、")}。全部采用后才能正式导出`);
    if (!picked.length) await recordExport(v, null, await renderShort(v));
    for (const [k, h] of picked.entries()) {
      const out = await renderShort(v, hookFinalPath(v, h.id), h.id);
      if (k === 0) fs.copyFileSync(out, finalPath(v));
      await recordExport(v, h, out);
    }
    saveShortVideo(v);
    refresh(v);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

/** 大脑（Kimi）检查一镜要看的东西：最终提示词、3D 摆位、图片文件、这一镜的生成记录 */
export async function brainShotInputs(videoId: string, shotId: string) {
  const v = load(videoId);
  const s = v.shots.find((x) => x.id === shotId);
  if (!s) throw new Error("镜头不存在");
  const dir = videoDir(v.projectId, v.id);
  const fj = s.frameJobId ? getJob(s.frameJobId) : null;
  const frame = fj ? jobFilePath(fj) : null;
  const angle = angleRefPath(v, s);
  const comp = s.compFile ? path.join(dir, s.compFile) : null;
  return {
    product: productText(v.projectId),
    framePrompt: promptForFrame(v, s),
    videoPrompt: promptForVideo(v, s),
    blocking: s.layout ? blockingText(s.layout, rigOf(v)) : "",
    comp: comp && fs.existsSync(comp) ? comp : null,
    frame: frame && fs.existsSync(frame) ? frame : null,
    angle: angle && fs.existsSync(angle) ? angle : null,
    refs: (await productRefFiles(v.projectId, v.colorId)).map((r) => r.file),
    jobs: listJobs(v.id)
      .filter((j) => j.shotId === s.id)
      .map((j) => ({ kind: j.kind, status: j.status, reason: j.reason, usd: j.actualUsd ?? j.estUsd, at: j.createdAt })),
  };
}

/** 3D 摆位换到另一台车：摄影机离看点的距离、看点高度（第 3 位是高度）、人偶离车的距离按握把高度比例缩放；产品姿势放平 */
function scaleLayout(l: NonNullable<ShortShot["layout"]>, k: number): NonNullable<ShortShot["layout"]> {
  const cameraPath = l.cameraPath && { ...l.cameraPath, keys: l.cameraPath.keys.map((key) => scaleCameraPose(key, k)) };
  return { ...scaleCameraPose(l, k), cameraPath, bikeLift: 0, bikePitch: 0, bikeRoll: 0, bikeGround: 0, props: undefined, figures: l.figures?.map((f) => (f.onProduct ? f : { ...f, dx: f.dx * k, dy: f.dy * k })) };
}

/** 存为模板：正文 + 第一个开头的文字、机位、场地内容、家庭位、节日；整条视频级的返工问题并进每镜特殊要求。不存生成结果和花费 */
export async function saveTemplateAction(videoId: string, name: string): Promise<Result<string>> {
  try {
    const v = load(videoId);
    const nm = name.trim().slice(0, 40);
    if (!nm) throw new Error("给模板起个名字");
    const body = v.shots.filter((s) => !s.hook);
    if (!body.length) throw new Error("还没有正文镜头，先出分镜再存模板");
    const hook = hooksOf(v)[0];
    const pick = hook ? [hook, ...body] : body;
    const lessons = [...new Set(v.shots.flatMap((s) => (s.issues ?? []).filter((i) => i.scope === "video").map((i) => i.text.trim())).filter(Boolean))];
    const scenes: TemplateScene[] = [];
    const keys = new Map<string, string>();
    const keyOf = (s: ShortShot) => {
      const sh = s.scene;
      if (!sh) return null;
      const id = `${sh.id}:${sh.v}`;
      if (!keys.has(id)) {
        const sc = getScene(sh.id);
        if (!sc) return null;
        const key = String(scenes.length + 1);
        scenes.push({ key, name: sc.name, description: sc.description, special: sc.special, outdoor: sc.outdoor, items: versionOf(sc, sh.v).items.filter((i) => !i.theme) });
        keys.set(id, key);
      }
      return keys.get(id)!;
    };
    const vt = videoTheme(v);
    const shots: TemplateShot[] = pick.map((s) => ({
      beat: s.beat,
      useSeconds: s.useSeconds,
      trimStart: s.trimStart,
      genSeconds: s.genSeconds,
      description: s.description,
      camera: s.camera,
      caption: s.caption,
      productNote: s.productNote,
      compositeNote: s.compositeNote,
      operator: s.operator,
      framePrompt: s.framePrompt,
      motionPrompt: s.motionPrompt,
      layout: s.layout,
      family: s.family,
      special: [s.special, ...lessons].filter(Boolean).join("；").slice(0, 600),
      hook: s.hook ? { ...s.hook, name: "原版" } : undefined,
      sceneKey: keyOf(s),
    }));
    const cast: TemplateCastMember[] = Object.keys(v.families ?? {}).flatMap((k) => {
      const f = castOf(v.families, Number(k));
      return f ? f.members.map((m) => ({ slot: Number(k), id: m.id, name: m.name, role: m.role, child: m.role === "son" || m.role === "daughter" || m.age < 14, family: f.name })) : [];
    });
    const id = createTemplate({ cast, name: nm, v: 1, baseTemplateId: v.templateId, theme: vt.theme, themeText: vt.themeText, resolution: v.resolution, room: v.room, fromProduct: getProduct(v.projectId)?.name || "", fromKind: rideKindOf(getProduct(v.projectId)?.rideKind, getProduct(v.projectId)?.category), gripY: rigOf(v).gripY, scenes, shots });
    revalidatePath("/projects/[id]/shorts", "page");
    return { result: id };
  } catch (e) {
    return fail(e);
  }
}

/** 模板里一键换节日：还没生成任何画面，不花钱；存成新版本，已经套用过的视频不受影响 */
export async function setTemplateThemeAction(templateId: string, theme: string, themeText = ""): Promise<Result<true>> {
  try {
    const tp = getTemplate(templateId);
    if (!tp) throw new Error("模板不存在");
    const t = findTheme(theme).id;
    const text = t === "custom" ? themeText.trim().slice(0, 300) : "";
    if (t === "custom" && !text) throw new Error("自定义节日要写清楚是什么节日");
    tp.theme = t;
    tp.themeText = text || undefined;
    tp.v += 1;
    saveTemplate(tp);
    revalidatePath("/projects/[id]/shorts", "page");
    return { result: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteTemplateAction(templateId: string): Promise<Result<true>> {
  try {
    deleteTemplate(templateId);
    revalidatePath("/projects/[id]/shorts", "page");
    return { result: true };
  } catch (e) {
    return fail(e);
  }
}

/** 从模板新建：场地复制到这个产品下、3D 按车的握把高度缩放、全部回到构图草案（每镜要重新存 3D 构图），节日按这次选的 */
/** 套模板：免费把旧产品名、旧家庭名、旧人名换成这个产品和家庭的；换不了的旧词记下来，在视频页顶部列出 */
function retargetFree(v: ShortVideo, tp: NonNullable<ReturnType<typeof getTemplate>>, product: string) {
  const fresh = Object.keys(v.families ?? {}).flatMap((k) => {
    const f = castOf(v.families, Number(k));
    return f ? [{ slot: Number(k), name: f.name, members: f.members }] : [];
  });
  const old = tp.cast ?? [];
  const mc = mapCast(old, fresh);
  const swaps: Swap[] = [...mc.swaps];
  const famLeft: string[] = [];
  for (const slot of new Set(old.map((o) => o.slot))) {
    const was = familyWord(old.find((o) => o.slot === slot)?.family ?? "");
    const now = fresh.find((f) => f.slot === slot);
    if (!was) continue;
    if (now) swaps.push({ from: was, to: familyWord(now.name) });
    else famLeft.push(was);
  }
  if (tp.fromProduct && product && tp.fromProduct !== product) swaps.push({ from: tp.fromProduct, to: product });
  const fields = ["caption", ...TEXT_FIELDS] as const;
  let n = 0;
  for (const s of v.shots) {
    for (const k of fields) {
      const r = swapText(s[k] ?? "", swaps);
      s[k] = r.text;
      n += r.n;
    }
    for (const f of s.layout?.figures ?? []) if (f.memberId && mc.ids.has(f.memberId)) f.memberId = mc.ids.get(f.memberId);
  }
  const mine = product.toLowerCase();
  const prodWords = tp.fromProduct === product ? [] : tp.fromProduct.split(/[^A-Za-z0-9]+/).filter((w) => w.length >= 3 && /[A-Za-z]/.test(w) && !mine.includes(w.toLowerCase()));
  const left = leftovers(
    v.shots.map((s, i) => ({ label: `#${i + 1}`, text: fields.map((k) => s[k] ?? "").join("\n") })),
    [...prodWords, ...mc.unmatched, ...famLeft],
  );
  const was = tp.theme ?? "none";
  const re = was !== v.theme ? THEME_WORDS[was] : undefined;
  if (re) {
    const g = new RegExp(re.source, "gi");
    v.shots.forEach((s, i) => {
      const hit = [...new Set(fields.flatMap((k) => (s[k] ?? "").match(g) ?? []))];
      if (hit.length) left.push(`#${i + 1}：还写着${findTheme(was).label}的 ${hit.map((h) => `「${h}」`).join("、")}（这条选的是${findTheme(v.theme ?? "none").label}）`);
    });
  }
  v.fromTemplate = { ...v.fromTemplate!, fromTheme: was, swapped: n, left };
}

export async function createFromTemplateAction(projectId: string, templateId: string, title: string, theme: string, themeText = "", families?: Record<string, string>): Promise<Result<string>> {
  try {
    if (!findLocalProject(projectId)) throw new Error("项目不存在");
    const tp = getTemplate(templateId);
    if (!tp) throw new Error("模板不存在");
    requireProductReady(projectId);
    requirePackaging(projectId, tp.baseTemplateId);
    const th = findTheme(theme).id;
    const text = th === "custom" ? themeText.trim().slice(0, 300) : "";
    if (th === "custom" && !text) throw new Error("自定义节日要写清楚是什么节日");
    const nm = title.trim().slice(0, 60) || `${tp.name} · ${listShortVideos(projectId).length + 1}`;
    const id = createShortVideo(projectId, nm, tp.baseTemplateId, { theme: th, themeText: text || undefined });
    const v = load(id);
    const m = getProductModel(projectId);
    const rig = (m && getRig(m.id)) || KB002_RIG;
    const k = Math.max(0.3, Math.min(3, rig.gripY / (tp.gripY || rig.gripY)));
    const scenes = new Map<string, Scene>();
    for (const t of tp.scenes) {
      scenes.set(t.key, createScene(projectId, { name: `${t.name}（${tp.name}）`.slice(0, 40), description: t.description, special: t.special, outdoor: t.outdoor, items: t.items, note: `从模板「${tp.name}」v${tp.v} 复制` }, []));
    }
    v.shots = tp.shots.map((t) => {
      const { sceneKey, layout, family, special, ...txt } = t;
      const s = cleanShot({ ...txt, id: undefined });
      s.layout = layout ? cameraStart(scaleLayout(layout, k), Boolean(s.hook?.selfie)) : null;
      const sc = sceneKey ? scenes.get(sceneKey) : undefined;
      if (sc) s.scene = themedScene(sc, sc.versions[sc.versions.length - 1].v, th, text);
      s.family = family;
      s.special = special;
      return s;
    });
    v.room = tp.room;
    v.resolution = tp.resolution;
    v.hooksReady = true;
    v.families = cleanFams(families);
    v.fromTemplate = { id: tp.id, v: tp.v, name: tp.name, fromProduct: tp.fromProduct, fromKind: tp.fromKind ?? rideKindOf(undefined, tp.fromProduct) };
    retargetFree(v, tp, getProduct(projectId)?.name || "");
    bindScenes(v);
    v.shots.forEach((s) => (s.textBasis = basisOf(s, placeOf(v, s))));
    saveShortVideo(v);
    refresh(v);
    return { result: id };
  } catch (e) {
    return fail(e);
  }
}

/** 套模板以后按这个产品改写全部镜头的文字（DeepSeek 文字调用 1 次，约 $0.01，不出图）；只在全部还是构图草案、没生成过时能用 */
export async function retargetTextAction(videoId: string): Promise<Result<{ notes: string[]; state: StudioState }>> {
  try {
    const v = load(videoId);
    const ft = v.fromTemplate;
    if (!ft) throw new Error("这条视频不是从模板套来的");
    if (ft.rewritten) throw new Error("已经改写过了；还要改就在镜头里逐镜改写");
    if (v.shots.some((s) => s.stage !== "draft")) throw new Error("有镜头已经确认构图，先退回构图再改写");
    if (listJobs(videoId).some((j) => j.status !== "failed")) throw new Error("这条视频已经生成过画面，不能整条改写");
    const p = getProduct(v.projectId);
    const kind = (k: string) => RIDE_KINDS.find((x) => x.k === k)?.label ?? k;
    const from = kind(rideKindOf(ft.fromKind, ft.fromProduct));
    const to = kind(rideKindOf(p?.rideKind, p?.category));
    const shots = v.shots.map((s) => ({ id: s.id, caption: s.caption, ...Object.fromEntries(TEXT_FIELDS.map((k) => [k, s[k]])) }));
    // 字幕里没提到产品就原样保留（比如结尾引导评论的关键词）
    const oldHoliday = ft.fromTheme && ft.fromTheme !== videoTheme(v).theme ? THEME_WORDS[ft.fromTheme] : undefined;
    const productWords = /bike|balance|tricycle|trike|scooter|ride|riding|pedal|kriddo|seat|handlebar|平衡|三轮|车/i;
    const { data } = await chatJson({
      system:
        "You adapt the text of a TikTok-style product video that was written for one product (sourceProduct) to a different product (targetProduct). Change only what depends on the product: its name, type, parts, colors, materials, features, and how a child rides or uses it (a balance bike is pushed along with both feet on the ground and has no pedals; a tricycle is pedaled with the feet on the pedals and steered with the handlebars). Use only facts from targetProduct.facts; never invent features, logos, colors, stickers or accessories. Keep everything else as it is: story beats, people, wardrobe, location, holiday decorations, camera and framing, mood, the casual phone-footage style and roughly the same length. A sentence that does not mention the product stays word for word. Keep each field's scope: framePrompt must not gain positions, poses, distances or camera details. Fields description, camera and productNote are in Simplified Chinese; framePrompt, motionPrompt and caption are in English (caption: short casual American English, keep any 'POV:' prefix; a caption that does not mention the product, such as a comment keyword call to action, stays exactly as it is). Output json: {\"shots\":[{\"id\":\"\",\"description\":\"\",\"camera\":\"\",\"productNote\":\"\",\"framePrompt\":\"\",\"motionPrompt\":\"\",\"caption\":\"\",\"notes\":[\"one short Simplified Chinese line per change\"]}]} with every input shot, same ids, same order.",
      user: JSON.stringify({
        sourceProduct: { name: ft.fromProduct, type: from },
        targetProduct: { facts: productText(v.projectId), type: to },
        ...(ft.fromTheme && ft.fromTheme !== videoTheme(v).theme
          ? { holidayChange: `The template was written for ${findTheme(ft.fromTheme).mood || "an ordinary day"}; this video is ${videoTheme(v).theme === "custom" ? videoTheme(v).themeText : findTheme(videoTheme(v).theme).mood || "an ordinary day with no holiday"}. Replace every old-holiday word, character, decoration and gift wrap (e.g. Santa, Christmas tree, stockings) with the new occasion in every field including caption; this overrides 'keep holiday decorations'.` }
          : {}),
        shots,
      }),
      maxTokens: 12_000,
      thinking: false,
      timeoutMs: 240_000,
    });
    const out = (data as { shots?: unknown[] } | null)?.shots;
    if (!Array.isArray(out) || !out.length) throw new AiError("AI 没有返回改写结果，请重试");
    const lim: Record<TextField, number> = { description: 600, camera: 200, productNote: 300, framePrompt: 2000, motionPrompt: 1000 };
    const notes: string[] = [];
    const caps = v.shots.map((s, i) => {
      const d = ((out.find((x) => (x as { id?: unknown })?.id === s.id) ?? out[i]) ?? {}) as Record<string, unknown>;
      for (const k of TEXT_FIELDS) {
        const x = d[k];
        if (typeof x === "string" && x.trim()) s[k] = x.trim().slice(0, lim[k]);
      }
      if (Array.isArray(d.notes)) d.notes.filter((n): n is string => typeof n === "string" && !!n.trim()).slice(0, 3).forEach((n) => notes.push(`#${i + 1} ${n.trim().slice(0, 120)}`));
      return typeof d.caption === "string" && d.caption.trim() && (productWords.test(s.caption) || !!oldHoliday?.test(s.caption)) ? d.caption.trim().slice(0, 160) : s.caption;
    });
    const en = await ensureEnglish(caps, billOf(v, ""));
    v.shots.forEach((s, i) => {
      s.caption = en[i];
      s.textBasis = basisOf(s, placeOf(v, s));
    });
    v.fromTemplate = { ...ft, rewritten: true };
    saveShortVideo(v);
    refresh(v);
    return { result: { notes, state: state(videoId) } };
  } catch (e) {
    return fail(e);
  }
}

/** AI 配乐报价：多长、多少钱、按什么要求做（不花钱） */
export async function quoteMusicAction(videoId: string): Promise<Result<{ seconds: number; usd: number; prompt: string }>> {
  try {
    const v = load(videoId);
    const seconds = musicSeconds(v);
    return { result: { seconds, usd: musicUsd(seconds), prompt: musicPrompt() } };
  } catch (e) {
    return fail(e);
  }
}

/** 用户批准后做一首配乐：价格比批准的高就不做 */
export async function makeMusicAction(videoId: string, approvedUsd: number): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const seconds = musicSeconds(v);
    const usd = musicUsd(seconds);
    if (usd > approvedUsd + 1e-9) throw new Error(`价格变了：现在要 $${usd.toFixed(2)}，没做。请重新点一次`);
    assertTrialBudget(usd);
    const prompt = musicPrompt();
    const buf = await composeMusic(prompt, seconds, MUSIC_MODEL);
    const file = `music-${randomUUID().replace(/-/g, "").slice(0, 8)}.mp3`;
    fs.writeFileSync(path.join(videoDir(v.projectId, v.id), file), buf);
    addLedgerEntry({ projectId: v.projectId, shotCode: `${v.title} / 配乐`, kind: "sound", model: `elevenlabs ${MUSIC_MODEL}`, usd, note: `短视频 · AI 配乐 ${seconds} 秒（纯音乐，按官方价估算）` });
    const cur = load(videoId);
    cur.music = { file, prompt, seconds, usd, at: new Date().toISOString() };
    cur.musicOn = true;
    saveShortVideo(cur);
    refresh(cur);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

const autopilotTicking = new Set<string>();
const autopilotDirty = new Set<string>();

async function pauseAutopilot(videoId: string, why: string): Promise<void> {
  const v = getShortVideo(videoId);
  if (!v?.autopilot || v.autopilot.status !== "running") return;
  v.autopilot = { ...v.autopilot, status: "paused", why };
  saveShortVideo(v);
  refresh(v);
}

function saveAutopilotNote(videoId: string, note: string): void {
  const v = getShortVideo(videoId);
  if (!v?.autopilot || v.autopilot.status !== "running" || !note) return;
  v.autopilot = { ...v.autopilot, notes: [...v.autopilot.notes, note] };
  saveShortVideo(v);
}

function currentAutopilotShot(v: ShortVideo): ShortShot | undefined {
  return [...v.shots.filter((s) => !s.hook), ...v.shots.filter((s) => s.hook)].find((s) => !s.endCard && s.stage !== "accepted");
}

async function startAutopilotJob(videoId: string, shotId: string, kind: "frame" | "video", reason: string): Promise<boolean> {
  const v = load(videoId);
  const currentRun = runs.get(runKey(videoId, shotId));
  if (currentRun && !currentRun.error) return false;
  if (v.autopilot?.status !== "running") return false;
  const s = v.shots.find((x) => x.id === shotId);
  if (!s) {
    await pauseAutopilot(videoId, "要做的镜头不见了，自动制作先停下");
    return false;
  }
  const seconds = kind === "video" ? s.genSeconds : 0;
  const quote = await quoteJobAction(videoId, shotId, kind, seconds, reason, false);
  if (quote.error || !quote.result) {
    await pauseAutopilot(videoId, quote.error ?? "算不出这一步的价格");
    return false;
  }
  if (quote.result.blocked[0]) {
    if (quote.result.blocked[0].startsWith("本镜还有任务在生成中")) return false;
    await pauseAutopilot(videoId, quote.result.blocked[0]);
    return false;
  }
  const jobs = listJobs(videoId).map(toJobView);
  const latest = load(videoId);
  const active = latest.autopilot;
  const currentShot = latest.shots.find((x) => x.id === shotId);
  if (!active || active.status !== "running") return false;
  if (!currentShot) {
    await pauseAutopilot(videoId, "要做的镜头不见了，自动制作先停下");
    return false;
  }
  const expected = kind === "frame"
    ? currentShot.stage === "comp_ok" || currentShot.stage === "frame_ready"
    : currentShot.stage === "frame_ok" || currentShot.stage === "video_ready";
  if (!expected) {
    const number = latest.shots.findIndex((x) => x.id === shotId) + 1;
    const label = currentShot.hook ? "开头的" : `#${number} `;
    await pauseAutopilot(videoId, `${label}状态变了，自动制作先停下`);
    return false;
  }
  const spent = autopilotSpent(latest, jobs);
  const spentIfDone = Math.max(0, spent - active.startSpent) + quote.result.approvalUsd;
  if (spentIfDone > active.capUsd + 1e-9) {
    await pauseAutopilot(
      videoId,
      `再做要 $${spentIfDone.toFixed(2)}，会超过你批的上限 $${active.capUsd.toFixed(2)}：要继续请点「继续」重新批`,
    );
    return false;
  }
  if (kind === "frame" && currentShot.stage === "frame_ready") {
    const rejected = await shotStageAction(videoId, shotId, "frame_reject");
    if (rejected.error) {
      await pauseAutopilot(videoId, rejected.error);
      return false;
    }
  }
  const beforeRun = load(videoId);
  if (beforeRun.autopilot?.status !== "running") return false;
  if (reason) {
    const tries = beforeRun.autopilot.tries[shotId] ?? { frame: 0, video: 0 };
    beforeRun.autopilot = {
      ...beforeRun.autopilot,
      tries: { ...beforeRun.autopilot.tries, [shotId]: { ...tries, [kind]: tries[kind] + 1 } },
    };
    saveShortVideo(beforeRun);
  }
  const started = await runJobAction(videoId, shotId, kind, seconds, reason, false, quote.result.approvalUsd);
  if (started.error) {
    if (started.error.startsWith("这一镜正在生成，等它完成")) return false;
    await pauseAutopilot(videoId, started.error);
    return false;
  }
  return true;
}

async function autopilotTick(videoId: string): Promise<void> {
  if (autopilotTicking.has(videoId)) {
    autopilotDirty.add(videoId);
    return;
  }
  autopilotTicking.add(videoId);
  try {
    for (let rerun = 0; rerun < 2; rerun++) {
      autopilotDirty.delete(videoId);
      try {
        for (let count = 0; count < 100; count++) {
          const v = load(videoId);
          const ap = v.autopilot;
          if (!ap || ap.status !== "running") return;
          const current = currentAutopilotShot(v);
          const run = current ? runs.get(runKey(videoId, current.id)) : undefined;
          if (run?.error) {
            await pauseAutopilot(videoId, run.error);
            return;
          }
          if (run) return; // 这一镜还在准备或生成（含剧本对账），等它完成再走下一步
          const jobs = listJobs(videoId).map(toJobView);
          const step = nextAutoStep({ ...v, hasCurrentExport: hasCurrentAutopilotExport(v) }, jobs, ap);
          if (step.do === "wait") return;
          if (step.do === "pause") {
            await pauseAutopilot(videoId, step.why);
            return;
          }
          if (step.do === "confirm") {
            const result = await shotStageAction(videoId, step.shotId, "confirm_comp");
            if (result.error) {
              await pauseAutopilot(videoId, result.error);
              return;
            }
            continue;
          }
          if (step.do === "frame" || step.do === "video") {
            await startAutopilotJob(videoId, step.shotId, step.do, step.reason);
            return;
          }
          if (step.do === "frame_ok" || step.do === "accept") {
            const action = step.do === "frame_ok"
              ? step.force ? "frame_ok_force" : "frame_ok"
              : step.force ? "accept_force" : "accept";
            const result = await shotStageAction(videoId, step.shotId, action, step.note);
            if (result.error) {
              await pauseAutopilot(videoId, result.error);
              return;
            }
            saveAutopilotNote(videoId, step.note);
            continue;
          }
          if (step.do === "music") {
            const quote = await quoteMusicAction(videoId);
            if (quote.error || !quote.result) {
              await pauseAutopilot(videoId, quote.error ?? "算不出配乐价格");
              return;
            }
            const latest = load(videoId);
            const cost = quote.result.usd;
            const spentIfDone = Math.max(0, autopilotSpent(latest, jobs) - ap.startSpent) + cost;
            if (spentIfDone > ap.capUsd + 1e-9) {
              await pauseAutopilot(
                videoId,
                `再做要 $${spentIfDone.toFixed(2)}，会超过你批的上限 $${ap.capUsd.toFixed(2)}：要继续请点「继续」重新批`,
              );
              return;
            }
            const result = await makeMusicAction(videoId, cost);
            if (result.error) {
              await pauseAutopilot(videoId, result.error);
              return;
            }
            continue;
          }
          if (step.do === "export") {
            const result = await renderShortAction(videoId);
            if (result.error) {
              await pauseAutopilot(videoId, result.error);
              return;
            }
            continue;
          }
          if (step.do === "done") {
            const latest = load(videoId);
            if (latest.autopilot?.status === "running") {
              latest.autopilot = { ...latest.autopilot, status: "done" };
              delete latest.autopilot.why;
              saveShortVideo(latest);
              refresh(latest);
            }
            return;
          }
        }
        throw new Error("自动步骤太多，已暂停，请联系管理员");
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        console.error("[autopilot]", videoId, why);
        await pauseAutopilot(videoId, why).catch((pauseError) => console.error("[autopilot] pause", pauseError));
        return;
      }
      if (!autopilotDirty.has(videoId)) break;
    }
  } finally {
    autopilotTicking.delete(videoId);
    if (autopilotDirty.delete(videoId)) void autopilotTick(videoId);
  }
}

const voicePending = (v: ShortVideo) => (v.voice?.lines ?? []).filter((l) => l.text.trim() && !l.file);

/** AI 写广告人声：对着观众介绍产品、最后叫人留言关键词；只用已确认的产品资料（花不到 $0.01 写文字） */
export async function writeVoiceLinesAction(videoId: string): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    if (!v.shots.some((s) => s.stage === "accepted")) throw new Error("镜头都做好、采用以后，再写旁白");
    const slots = voiceSlots(v);
    const shots = slots.map((x) => {
      const s = v.shots.find((y) => y.id === x.shotId)!;
      return { id: x.shotId, opening: x.hook, seconds: x.seconds, maxWords: maxWords(x.seconds), picture: s.description, caption: s.caption };
    });
    const keyword = ctaKeyword(v.shots.map((s) => s.caption));
    const { data } = await chatJson({
      system:
        "You write the advertising voiceover for a short TikTok product video. A narrator speaks over the clips TO THE VIEWERS: a real parent who owns the product and recommends it, casual and warm like a TikTok creator, not a TV announcer. " +
        "This is NOT dialogue: never talk to or as the people on screen (no 'buddy', 'sweetie', no lines a character would say), never just describe what happens in the picture. Talk to the viewer with 'you' / 'your kid'. " +
        "Write ONE English line per segment, in order. Each line must fit its segment: at most maxWords words (count them; a longer line gets cut off in the video). Short and punchy beats complete. " +
        "Opening line: a hook in the first second that makes a parent keep watching. Middle lines: introduce the product: say what it is (brand + product type in plain English, e.g. 'the KRIDDO balance bike'; never model codes or Chinese) and give one concrete selling point per line, chosen to match that segment's picture. " +
        "Last line: tell viewers to comment ctaKeyword to get the link (use the keyword exactly, in capitals); if ctaKeyword is null, tell them to comment if they want the link. " +
        "Only use facts and selling points from productFacts. Never invent prices, discounts, ages, weights, safety claims, awards or other brands. No emojis, no hashtags. " +
        'Return JSON only: {"lines": [{"id": string, "text": string}]}.',
      user: JSON.stringify({ productFacts: productText(v.projectId, true), ctaKeyword: keyword, shots }),
      maxTokens: 2000,
      thinking: false,
      timeoutMs: 120_000,
      bill: billOf(v, "写旁白"),
    });
    const out = (data as { lines?: unknown[] } | null)?.lines;
    if (!Array.isArray(out) || !out.length) throw new AiError("AI 没有写出旁白，请重试");
    const cur = load(videoId);
    const lines = slots.map((x, i) => {
      const d = ((out.find((y) => (y as { id?: unknown })?.id === x.shotId) ?? out[i]) ?? {}) as { text?: unknown };
      let text = typeof d.text === "string" ? d.text.trim().slice(0, 300) : "";
      if (i === slots.length - 1 && keyword && !new RegExp(`\\b${keyword}\\b`, "i").test(text)) text = `Comment ${keyword} and I'll send you the link.`;
      return { shotId: x.shotId, text };
    });
    cur.voice = { voiceId: cur.voice?.voiceId ?? VOICES[0].id, lines, usd: cur.voice?.usd ?? 0 };
    saveShortVideo(cur);
    refresh(cur);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

/** 改旁白、换声音、开关人声（免费）：改过的句子和换声音后要重新配音 */
export async function saveVoiceAction(videoId: string, patch: { voiceId?: string; lines?: { shotId: string; text: string }[]; voiceOn?: boolean }): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    if (patch.voiceOn !== undefined) v.voiceOn = patch.voiceOn === true;
    if (v.voice && patch.voiceId && VOICES.some((x) => x.id === patch.voiceId) && patch.voiceId !== v.voice.voiceId) {
      v.voice.voiceId = patch.voiceId;
      v.voice.lines = v.voice.lines.map((l) => ({ shotId: l.shotId, text: l.text }));
    }
    if (v.voice && patch.lines)
      v.voice.lines = v.voice.lines.map((l) => {
        const n = patch.lines!.find((x) => x.shotId === l.shotId);
        const text = n ? n.text.trim().slice(0, 300) : l.text;
        return text === l.text ? l : { shotId: l.shotId, text };
      });
    saveShortVideo(v);
    refresh(v);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

/** 配音报价：还没配的句子一共多少字母、多少钱（不花钱） */
export async function quoteVoiceAction(videoId: string): Promise<Result<{ lines: number; chars: number; usd: number; voice: string }>> {
  try {
    const v = load(videoId);
    const todo = voicePending(v);
    if (!todo.length) throw new Error("没有要配音的句子：先写旁白");
    if (todo.some((line) => hasHan(line.text))) throw new Error(SPEECH_BLOCK);
    const chars = todo.reduce((a, l) => a + l.text.trim().length, 0);
    return { result: { lines: todo.length, chars, usd: voiceUsd(chars), voice: voiceLabel(v.voice?.voiceId) } };
  } catch (e) {
    return fail(e);
  }
}

async function audioSeconds(file: string): Promise<number> {
  if (!ffmpegPath) throw new Error("找不到 ffmpeg");
  const err = await execFileP(ffmpegPath, ["-i", file]).then(() => "", (e: { stderr?: string }) => e.stderr ?? "");
  const m = err.match(/Duration: (\d+):(\d+):([\d.]+)/);
  if (!m) throw new Error("读不出配音的长度");
  return Math.round((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 100) / 100;
}

/** 用户批准后配音：只配还没配的句子；价格比批准的高就不做；配出几句就记几句的钱 */
export async function makeVoiceAction(videoId: string, approvedUsd: number): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const todo = voicePending(v);
    if (!todo.length) throw new Error("没有要配音的句子：先写旁白");
    if (todo.some((line) => hasHan(line.text))) throw new Error(SPEECH_BLOCK);
    const chars = todo.reduce((a, l) => a + l.text.trim().length, 0);
    const usd = voiceUsd(chars);
    if (usd > approvedUsd + 1e-9) throw new Error(`价格变了：现在要 $${usd.toFixed(2)}，没做。请重新点一次`);
    assertTrialBudget(usd);
    const dir = videoDir(v.projectId, v.id);
    const voiceId = v.voice!.voiceId;
    const made: { shotId: string; file: string; seconds: number; chars: number }[] = [];
    let error: unknown = null;
    for (const l of todo) {
      try {
        const buf = await speak(l.text.trim(), voiceId, VOICE_MODEL);
        const file = `voice-${randomUUID().replace(/-/g, "").slice(0, 8)}.mp3`;
        fs.writeFileSync(path.join(dir, file), buf);
        made.push({ shotId: l.shotId, file, seconds: await audioSeconds(path.join(dir, file)), chars: l.text.trim().length });
      } catch (e) {
        error = e;
        break;
      }
    }
    const done = made.reduce((a, m) => a + m.chars, 0);
    const paid = made.length ? voiceUsd(done) : 0;
    if (made.length)
      addLedgerEntry({ projectId: v.projectId, shotCode: `${v.title} / 人声`, kind: "sound", model: `elevenlabs ${VOICE_MODEL}`, usd: paid, note: `短视频 · AI 人声 ${made.length} 句 ${done} 个字母（${voiceLabel(voiceId)}，按官方价估算）` });
    const cur = load(videoId);
    if (cur.voice) {
      cur.voice.lines = cur.voice.lines.map((l) => {
        const m = made.find((x) => x.shotId === l.shotId);
        return m ? { ...l, file: m.file, seconds: m.seconds } : l;
      });
      cur.voice.usd = Math.round((cur.voice.usd + paid) * 1000) / 1000;
      cur.voice.at = new Date().toISOString();
      if (made.length) cur.voiceOn = true;
    }
    saveShortVideo(cur);
    refresh(cur);
    if (error) throw error;
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

/** 画布：存卡片位置、便签、版本卡和镜头连线（免费，不改镜头本身） */
export async function saveCanvasAction(videoId: string, canvas: unknown): Promise<{ error?: string }> {
  try {
    const v = load(videoId);
    v.canvas = cleanCanvas(canvas);
    saveShortVideo(v);
    return {};
  } catch (e) {
    return fail(e);
  }
}

/** 画布上把场景卡 / 家庭卡连到镜头：这一镜改用它（免费）。只有还没确认构图、没出过图的镜头能换；换了要重新摆 3D */
export async function canvasLinkAction(videoId: string, shotId: string, kind: "scene" | "family", ref: string): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    if (!s) throw new Error("镜头不存在");
    if (kind === "scene" && s.scene?.id === ref) {
      if (!s.scenePinned) {
        s.scenePinned = true;
        saveShortVideo(v);
        refresh(v);
      }
      return { result: state(videoId) };
    }
    if (kind === "family" && famOf(s, v) === Number(ref)) return { result: state(videoId) };
    if (s.stage !== "draft" || s.frameJobId || s.videoJobId) throw new Error("这一镜已经确认构图或出过图：要换，先在镜头页点「退回构图」");
    if (listJobs(videoId).some((j) => j.shotId === s.id && (j.status === "submitting" || j.status === "submitted"))) throw new Error("这一镜正在生成，等生成完再换");
    if (kind === "scene") {
      const sc = getScene(ref);
      if (!sc) throw new Error("场景不存在");
      const { theme, themeText } = videoTheme(v);
      s.scene = themedScene(sc, sc.versions[sc.versions.length - 1].v, theme, themeText);
      s.scenePinned = true;
    } else {
      const slot = Number(ref);
      if (!Number.isInteger(slot) || slot < 1 || (slot > 1 && !v.families?.[String(slot)])) throw new Error("这条视频没有这个家庭");
      s.family = slot;
      s.filmer = undefined;
      if (s.layout?.figures) s.layout.figures = s.layout.figures.map(({ memberId: _m, h: _h, ...f }) => (void _m, void _h, f));
    }
    s.compFile = null;
    saveShortVideo(v);
    refresh(v);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

/** 画布上的版本卡「用这一版」：换回这一镜以前出过的某张首帧（免费）。视频做好以后不能换；3D 改过的旧首帧对不上，也不能换 */
export async function pickFrameAction(videoId: string, shotId: string, jobId: string): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    const s = v.shots.find((x) => x.id === shotId);
    if (!s) throw new Error("镜头不存在");
    const j = listJobs(videoId).find((x) => x.id === jobId);
    if (!j || j.shotId !== s.id || j.kind !== "frame" || j.status !== "completed") throw new Error("这张首帧不存在");
    if (s.frameJobId === jobId && s.stage !== "comp_ok") return { result: state(videoId) };
    if (!["comp_ok", "frame_ready", "frame_ok"].includes(s.stage)) throw new Error("这一镜的视频已经做好了：要换首帧，先在镜头页点「退回返工」");
    if (compSavedAt(s.compFile) > Date.parse(j.createdAt)) throw new Error("这张首帧出图以后 3D 构图改过了，对不上：只能用新出的");
    s.frameJobId = jobId;
    s.stage = "frame_ready";
    await auditStage(v, s, "用回以前的首帧", jobId);
    saveShortVideo(v);
    refresh(v);
    return { result: state(videoId) };
  } catch (e) {
    return fail(e);
  }
}

/** 画布「按连线顺序导出」：先把镜头顺序改成连线顺序（镜头页跟着变），再走正式导出（本机拼，免费，检查照旧） */
export async function canvasExportAction(videoId: string, canvas: unknown): Promise<Result<StudioState>> {
  try {
    const v = load(videoId);
    v.canvas = cleanCanvas(canvas);
    const chain = seqChains(v.canvas)[0] ?? [];
    if (!chain.length) throw new Error("还没连线：从一张镜头卡的「结尾」拉到下一张的「开头」");
    const o = orderFromChain(chain, v.canvas.nodes, v.shots, (id) => `#${v.shots.findIndex((x) => x.id === id) + 1}`);
    if ("error" in o) throw new Error(o.error);
    const body = o.body.map((id) => v.shots.find((x) => x.id === id)!);
    v.shots = [...v.shots.filter((x) => x.hook), ...body];
    if (o.hook) v.exportHooks = [o.hook, ...(v.exportHooks ?? []).filter((id) => id !== o.hook)];
    saveShortVideo(v);
    return await renderShortAction(videoId);
  } catch (e) {
    return fail(e);
  }
}
