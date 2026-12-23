import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import Database from "better-sqlite3";
import ffmpegPath from "ffmpeg-static";
import sharp from "sharp";
import { ARK_VIDEO_MODEL, arkGetTask, arkSubmitComparison, arkUsd, CNY_PER_USD } from "@/lib/ark";
import { currentCameraExport } from "@/lib/camera-greybox";
import { uploadToFal } from "@/lib/fal";
import { falGetImage, falSubmitImage } from "@/lib/fal-image";
import { deleteRequest, estimate, getStatus, HiggsfieldError, submit, uploadFile, type HfRequest } from "@/lib/higgsfield";
import { DATA_DIR } from "@/lib/db";
import { frameModelOf, shotHasPeople, type ShortShot, type ShortVideo } from "@/lib/shorts";
import { dropCameraMoves, moveText } from "@/lib/shorts-set";
import { localPath, storageKey } from "@/lib/storage";

const CAP = 2.60;
const REF_SECONDS = 3;
const VIDEO_SECONDS = 4;
const B_PROMPT = "\nUse the reference video only for camera movement and timing; follow its whole path over the output duration. Use the reference image for photorealistic appearance. Do not reproduce grey geometry.";
const B_MODELS = {
  // 480p with video input: https://open.higgsfield.ai/models/bytedance/seedance-2.5/reference-to-video/playground
  "bytedance/seedance-2.5/reference-to-video": 0.1387,
  "bytedance/seedance-2.0/reference-to-video": 0.0991,
} as const;
type BModel = keyof typeof B_MODELS;
const DEFAULT_B_MODEL: BModel = "bytedance/seedance-2.5/reference-to-video";
const EXPIRY = 3600;
const money = (n: number) => `$${n.toFixed(4)}`;
type Route = "A" | "B";
const ALL_ROUTES = ["A", "B"] as const;
type Ratio = "9:16" | "16:9";
type JobRow = { output_file: string | null; model: string; params: string };
type Setting = { key?: string; keyId?: string; secret?: string };
type StepKey = { shotId: string } & ({ step: "end-image" } | { route: Route });
type VideoProvider = "ark" | "higgsfield";
type VideoSource = { provider: VideoProvider; model?: string };
type StepState = { status?: "submitting" | "rejected"; requestId?: string; reservedUsd?: number; usd?: number; pricing?: string } & Partial<VideoSource>;
type RunEvent = (StepKey & StepState & { completionTokens?: number; error?: string }) | { status: "ready"; reservedUsd: number };
type RunJournal = {
  projectId: string; videoId: string; shotIds: string[];
  estimateUsd: number; capUsd: number; trackedUsd: number; events: RunEvent[];
};
type Candidate = {
  shot: ShortShot;
  first: string;
  video: string;
  start: string;
  end: string;
  model: ReturnType<typeof frameModelOf>;
  framePrompt: string;
  videoPrompt: string;
};

export function videoQuote(route: Route, bModel = DEFAULT_B_MODEL) {
  if (route === "B") return VIDEO_SECONDS * B_MODELS[bModel];
  return videoActual(route, Math.ceil(854 * 480 * 24 / 1024 * VIDEO_SECONDS));
}

export function videoActual(route: Route, tokens: number) {
  return route === "A" ? arkUsd(tokens) : tokens * 42 / 1e6 / CNY_PER_USD;
}

function reserveArkA() {
  // Use the app's wider 480p dimension for headroom and round the dollar allowance up to cents.
  const tokens = Math.ceil(864 * 480 * 24 / 1024 * VIDEO_SECONDS);
  return Math.ceil(videoActual("A", tokens) * 100) / 100;
}

export function assertBudget(spent: number, remaining: number) {
  if (!Number.isFinite(spent + remaining) || Math.round((spent + remaining) * 1e6) > CAP * 1e6) {
    throw new Error(`Budget stop: ${money(spent)} tracked + ${money(remaining)} reserved exceeds ${money(CAP)}. No further generations submitted.`);
  }
}

function setting(db: Database.Database, provider: string): Setting {
  const r = db.prepare("SELECT value FROM settings WHERE key = ?").get(provider) as { value: string } | undefined;
  return r ? JSON.parse(r.value) as Setting : {};
}

export function comparisonCameraExport(v: ShortVideo, shot: ShortShot) {
  const refs = currentCameraExport(v, shot);
  if (!refs?.cameraPath || !shot.layout) {
    throw new Error(`镜头 ${shot.id} 缺少带运镜路径的当前灰模：打开运镜时间轴 → 导出灰模（MP4 + 首尾帧）。`);
  }
  return { ...refs, motion: moveText({ ...shot.layout, cameraPath: refs.cameraPath }) };
}

function load(projectId: string, videoId: string, shotIds: string[], run: boolean, needsEndImage: boolean) {
  const db = new Database(path.join(DATA_DIR, "productdrama.db"), { readonly: true, fileMustExist: true });
  try {
    const row = db.prepare("SELECT title, updated_at, data FROM short_videos WHERE id = ? AND project_id = ? AND deleted_at IS NULL")
      .get(videoId, projectId) as { title: string; updated_at: string; data: string } | undefined;
    if (!row) throw new Error("找不到该项目里的视频。");
    const v: ShortVideo = { ...JSON.parse(row.data), id: videoId, projectId, title: row.title, updatedAt: row.updated_at };
    const file = (name: string) => localPath(storageKey(projectId, "shorts", videoId, name));
    const job = db.prepare("SELECT output_file, model, params FROM gen_jobs WHERE id = ? AND project_id = ? AND video_id = ? AND shot_id = ? AND kind = 'frame' AND status = 'completed'");
    const original = db.prepare("SELECT output_file, model, params FROM gen_jobs WHERE project_id = ? AND video_id = ? AND shot_id = ? AND kind = 'frame' AND model = ? AND status = 'completed' ORDER BY created_at DESC LIMIT 1");
    const shots: Candidate[] = shotIds.map((id) => {
      const shot = v.shots.find((s) => s.id === id);
      if (!shot?.layout) throw new Error(`镜头 ${id} 不存在或还没有 3D 布景。`);
      const active = job.get(shot.frameJobId, projectId, videoId, id) as JobRow | undefined;
      if (!active?.output_file) throw new Error(`镜头 ${id} 没有已完成的首帧。`);
      const refs = comparisonCameraExport(v, shot);
      const model = frameModelOf(shot);
      const source = !needsEndImage ? undefined : active.model === model.model ? active : original.get(projectId, videoId, id, model.model) as JobRow | undefined;
      const oldPrompt = source ? (JSON.parse(source.params) as { prompt?: string }).prompt : undefined;
      const storedPrompt = oldPrompt || shot.framePrompt;
      if (needsEndImage && !storedPrompt?.trim()) throw new Error(`镜头 ${id} 没有可复用的首帧提示词。`);
      const endInstruction = "Generate the final frame, NOT the opening frame. Image 1 is the approved opening photo: match its subject, product geometry, logo, room, wardrobe and lighting. Image 2 is the authoritative final composition: match its camera angle, framing and pose. Its grey blocks are guides only; render a natural phone photograph, not a grey-box. Disregard earlier instructions about the opening camera position.";
      const framePrompt = `${endInstruction}\n${(storedPrompt ?? "").split("\n").filter((line) => !/^Image \d/.test(line)).join("\n")}`.slice(0, model.id === "sunburst" ? 5000 : undefined);
      const videoPrompt = [
        dropCameraMoves(shot.motionPrompt || shot.description || ""),
        refs.motion,
        shotHasPeople(shot) ? "No new people enter. Preserve the same people and wardrobe." : "No people appear. The product stays stationary.",
        "Keep the exact product shape, parts, color and logo, room and lighting. Natural handheld phone footage at real-time speed. No text or overlays.",
      ].filter(Boolean).join("\n");
      return { shot, first: file(active.output_file), video: file(refs.video), start: file(refs.start), end: file(refs.end), model, framePrompt, videoPrompt };
    });
    return { shots, ark: run ? setting(db, "ark") : {}, fal: run ? setting(db, "fal") : {}, hf: run ? setting(db, "higgsfield") : {} };
  } finally {
    db.close();
  }
}

const exec = promisify(execFile);
async function ffmpeg(args: string[]) {
  if (!ffmpegPath) throw new Error("找不到 ffmpeg-static；请先安装仓库依赖。");
  return exec(ffmpegPath, ["-nostdin", "-hide_banner", ...args], { timeout: 90_000 });
}

function box(w: number, h: number) {
  return `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
}

export async function prepareRef(file: string, output: string, w: number, h: number) {
  const info = await ffmpeg(["-i", file, "-t", "0.05", "-f", "null", "-"]);
  const m = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(info.stderr);
  if (!m) throw new Error("无法读取灰模视频时长，请重新导出。");
  const seconds = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  if (!(seconds > 0)) throw new Error("灰模视频时长为 0，请重新导出。");
  await ffmpeg(["-loglevel", "error", "-i", file, "-an", "-vf",
    `setpts=${REF_SECONDS / seconds}*PTS,fps=24,${box(w, h)},tpad=stop_mode=clone:stop_duration=1`,
    "-frames:v", String(REF_SECONDS * 24), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output]);
}

export async function compare(grey: string, clip: string, output: string, w: number, h: number) {
  await ffmpeg(["-loglevel", "error", "-i", grey, "-i", clip, "-filter_complex",
    `[0:v]setpts=4/3*PTS,fps=24,${box(w, h)},tpad=stop_mode=clone:stop_duration=1[g];[1:v]fps=24,${box(w, h)}[v];[g][v]hstack=inputs=2:shortest=1`,
    "-t", "4", "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output]);
}

async function writeAtomically(target: string, write: (tmp: string) => Promise<unknown>) {
  const ext = path.extname(target);
  const tmp = `${target.slice(0, target.length - ext.length)}.${randomUUID()}.partial${ext}`;
  try {
    await write(tmp);
    await rename(tmp, target);
  } finally {
    await rm(tmp, { force: true });
  }
}

async function download(url: string, target: string) {
  if (new URL(url).protocol !== "https:") throw new Error("Provider did not return an HTTPS download.");
  const r = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!r.ok || !r.body) throw new Error(`Download failed (HTTP ${r.status}).`);
  await writeAtomically(target, (tmp) => pipeline(
    Readable.fromWeb(r.body as NodeReadableStream<Uint8Array>), createWriteStream(tmp, { flags: "wx" }),
  ));
}

export function errorMessage(error: unknown, secrets: readonly string[] = []) {
  const status = error instanceof HiggsfieldError && error.status ? `HTTP ${error.status}: ` : "";
  let message = error instanceof Error ? error.message : String(error);
  message = message.replace(/(?:https?:\/\/|data:)[^\s"'<>）]+/gi, "[redacted URL]")
    .replace(/\bBearer\s+[^\s"',;）]+/gi, "Bearer [redacted]");
  for (const secret of [...new Set(secrets)].filter(Boolean).sort((a, b) => b.length - a.length)) {
    message = message.replaceAll(secret, "[redacted]");
  }
  return status + message;
}

export async function poll<T extends HfRequest>(
  get: () => Promise<T>, id: string, describe: (error: unknown) => string = errorMessage,
  clock = { now: Date.now, wait: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)), warn: console.warn },
) {
  const until = clock.now() + 20 * 60_000;
  let delay = 5_000;
  while (clock.now() < until) {
    let r: T | undefined;
    try {
      r = await get();
    } catch (error) {
      clock.warn(`Provider job ${id} status check failed: ${describe(error)}`);
    }
    if (r) {
      if (r.status === "completed") return r;
      if (r.status === "failed" || r.status === "nsfw" || r.status === "canceled") {
        throw new Error(`Provider job ${id} ended with status ${r.status}. No retry submitted.`);
      }
      delay = 5_000;
    }
    const wait = Math.min(delay, until - clock.now());
    if (wait > 0) await clock.wait(wait);
    if (!r) delay = Math.min(30_000, delay * 2);
  }
  throw new Error(`Provider job ${id} timed out. Check the provider dashboard before retrying.`);
}

export async function runArgs(argv: string[]) {
  const usage = "Usage: npx --no-install tsx scripts/route-ab-test.ts (PROJECT_ID VIDEO_ID SHOT_ID_1 SHOT_ID_2 SHOT_ID_3 | --resume RUN_DIR) [--routes A|B|A,B] [--shots SHOT_ID[,SHOT_ID...]] [--b-model MODEL_ID] [--reference-url SHOT_ID=https://...] [--retry-unconfirmed] [--yes]";
  const positional: string[] = [];
  const referenceUrls = new Map<string, URL>();
  let run = false, retryUnconfirmed = false, selectedRoutes: readonly Route[] | undefined;
  let requestedBShots: string[] | undefined, selectedBModel: BModel | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--yes") run = true;
    else if (arg === "--retry-unconfirmed") retryUnconfirmed = true;
    else if (arg === "--routes") {
      const value = argv[++i];
      if (selectedRoutes || (value !== "A" && value !== "B" && value !== "A,B")) {
        throw new Error("--routes requires exactly one of A, B, or A,B.");
      }
      selectedRoutes = value === "A,B" ? ALL_ROUTES : [value];
    } else if (arg === "--shots") {
      const ids = argv[++i]?.split(",");
      if (requestedBShots || !ids?.length || ids.some((id) => !id || id.startsWith("-")) || new Set(ids).size !== ids.length) {
        throw new Error("--shots requires distinct comma-separated shot IDs.");
      }
      requestedBShots = ids;
    } else if (arg === "--b-model") {
      const value = argv[++i];
      if (selectedBModel || !value || !Object.hasOwn(B_MODELS, value)) {
        throw new Error(`--b-model requires one of: ${Object.keys(B_MODELS).join(", ")}.`);
      }
      selectedBModel = value as BModel;
    } else if (arg === "--reference-url") {
      const value = argv[++i] ?? "";
      const split = value.indexOf("=");
      const shotId = value.slice(0, split);
      const rawUrl = value.slice(split + 1);
      const url = /^https:\/\//i.test(rawUrl) && URL.canParse(rawUrl) ? new URL(rawUrl) : null;
      if (split <= 0 || !url || url.username || url.password) {
        throw new Error("--reference-url requires SHOT_ID=https://... with no URL username or password.");
      }
      if (referenceUrls.has(shotId)) throw new Error("Duplicate --reference-url for a shot.");
      referenceUrls.set(shotId, url);
    } else positional.push(arg);
  }
  const routes = selectedRoutes ?? ALL_ROUTES;
  let output: string | undefined;
  const resume = positional.indexOf("--resume");
  if (resume >= 0) {
    const dir = positional[resume + 1];
    if (positional.length !== 2 || resume !== 0 || !dir || dir.startsWith("-")) throw new Error(usage);
    output = path.resolve(dir);
  }
  const journal = output ? JSON.parse(await readFile(path.join(output, "run.json"), "utf8")) as RunJournal : undefined;
  if (output && (!journal || !Number.isFinite(journal.trackedUsd) || journal.trackedUsd < 0 ||
    !Array.isArray(journal.shotIds) || !Array.isArray(journal.events))) throw new Error("Invalid run.json; cannot safely resume.");
  const [projectId, videoId, ...shotIds] = journal ? [journal.projectId, journal.videoId, ...journal.shotIds] : positional;
  if (shotIds.length !== 3 || new Set(shotIds).size !== 3 || [projectId, videoId, ...shotIds].some((id) => typeof id !== "string" || !id || id.startsWith("-"))) {
    throw new Error(usage);
  }
  if ([...referenceUrls.keys()].some((shotId) => !shotIds.includes(shotId))) {
    throw new Error("--reference-url must name a shot in the run.");
  }
  if ((requestedBShots || selectedBModel) && !routes.includes("B")) throw new Error("--shots and --b-model apply only to Route B.");
  if (requestedBShots?.some((id) => !shotIds.includes(id))) throw new Error("--shots must name shots in the run.");
  const bShotIds = routes.includes("B") ? shotIds.filter((id) => !requestedBShots || requestedBShots.includes(id)) : [];
  const bModel = selectedBModel ?? DEFAULT_B_MODEL;
  return { run, output, journal, projectId, videoId, shotIds, routes, bShotIds, bModel, retryUnconfirmed, referenceUrls };
}

export async function referenceVideoUrl(override: URL | undefined, upload: () => Promise<string>, log = console.log) {
  if (!override) return upload();
  log(`Route B reference host: ${override.host}`);
  return override.href;
}

export function recordedStep(events: RunEvent[], key: StepKey): StepState {
  const state: StepState = {};
  for (const event of events) {
    if (!("shotId" in event) || event.shotId !== key.shotId) continue;
    if ("step" in key ? !("step" in event) : !("route" in event) || key.route !== event.route) continue;
    Object.assign(state, event);
  }
  if ((state.usd !== undefined && (!Number.isFinite(state.usd) || state.usd < 0 || !state.requestId)) ||
    (state.requestId !== undefined && (typeof state.requestId !== "string" || !state.requestId)) ||
    (state.provider !== undefined && state.provider !== "ark" && state.provider !== "higgsfield") ||
    (state.reservedUsd !== undefined && (!Number.isFinite(state.reservedUsd) || state.reservedUsd <= 0))) {
    throw new Error(`Invalid run.json entry for shot ${key.shotId}; cannot safely resume.`);
  }
  return state;
}

export function outstandingBudget(events: RunEvent[], reservations: { key: StepKey; usd: number }[]) {
  return reservations.reduce((total, { key, usd }) => {
    const state = recordedStep(events, key);
    return total + (state.usd === undefined ? (state.requestId ? state.reservedUsd ?? usd : usd) : 0);
  }, 0);
}

export function routeReservations(shotId: string, routes: readonly Route[], imageUsd: number, bUsd = videoQuote("B")) {
  const reservations: { key: StepKey; usd: number }[] = routes.map((route) => ({ key: { shotId, route }, usd: route === "A" ? reserveArkA() : bUsd }));
  if (routes.includes("A")) reservations.unshift({ key: { shotId, step: "end-image" }, usd: imageUsd });
  return reservations;
}

export function videoSource(route: Route, state: StepState, bModel: BModel): VideoSource {
  if (state.requestId) {
    const provider = state.provider ?? "ark";
    return { provider, model: state.model ?? (provider === "ark" ? ARK_VIDEO_MODEL : undefined) };
  }
  return route === "A" ? { provider: "ark", model: ARK_VIDEO_MODEL } : { provider: "higgsfield", model: bModel };
}

export async function prepareHiggsfieldB(
  model: BModel, prompt: string, ratio: Ratio, first: string, reference: string, override: URL | undefined,
  upload: (file: string, mime: string) => Promise<string>,
  quote: (model: BModel, input: Record<string, unknown>) => Promise<{ usd: number }>,
  warn = console.warn,
) {
  const [image, video] = await Promise.all([
    upload(first, "image/jpeg"),
    referenceVideoUrl(override, () => upload(reference, "video/mp4")),
  ]);
  const input = {
    prompt, image_urls: [image], video_urls: [video], duration: VIDEO_SECONDS,
    resolution: "480p", aspect_ratio: ratio, generate_audio: false,
  };
  const { usd } = await quote(model, input);
  if (Number.isFinite(usd) && usd > 0) return { input, usd, pricing: "exact-input Higgsfield quote" };
  if (model !== DEFAULT_B_MODEL) throw new Error("Higgsfield Route B did not provide a positive dollar quote; no task submitted.");
  const listUsd = input.duration * B_MODELS[model];
  warn(`Higgsfield Route B did not provide a positive dollar quote. Using published 480p video-input list pricing (${money(listUsd)}); actual account charges may differ.`);
  return { input, usd: listUsd, pricing: "published Higgsfield list pricing (480p with video input)" };
}

export async function runStep<T>(step: {
  key: StepKey; state: StepState; reservedUsd: number; outputReady: boolean;
  source?: VideoSource;
  reservedPricing?: string;
  retryUnconfirmed?: boolean; describe?: (error: unknown) => string;
  checkBudget: () => void; record: (event: RunEvent) => Promise<void>;
  prepareSubmit: () => Promise<() => Promise<string>>; poll: (id: string) => Promise<T>;
  cost: (result: T) => { usd: number; completionTokens?: number; pricing?: string };
  save: (result: T, id: string) => Promise<void>;
}) {
  const { key, state, record, reservedUsd } = step;
  const eventKey = { ...key, ...step.source };
  let requestId = state.requestId;
  if (state.usd !== undefined && step.outputReady) return;
  if (!requestId) {
    if (state.status === "submitting" && !step.retryUnconfirmed) {
      throw new Error(`Shot ${key.shotId} ${"route" in key ? `route ${key.route}` : key.step}: submission recorded without a request ID; refusing to risk a duplicate charge. Use --retry-unconfirmed only after confirming no task was created.`);
    }
    step.checkBudget();
    const submit = await step.prepareSubmit();
    await record({ ...eventKey, status: "submitting", reservedUsd, ...(step.reservedPricing && { pricing: step.reservedPricing }) });
    try {
      requestId = await submit();
    } catch (error) {
      if (error instanceof HiggsfieldError && error.status && error.status >= 400 && error.status < 500) {
        await record({ ...eventKey, status: "rejected", error: (step.describe ?? errorMessage)(error) });
      }
      throw error;
    }
    if (!requestId) throw new Error("Provider did not return a request ID. Check the dashboard and run.json.");
    await record({ ...eventKey, requestId });
  }
  const result = await step.poll(requestId);
  if (state.usd === undefined) await record({ ...eventKey, requestId, ...step.cost(result) });
  if (!step.outputReady) await step.save(result, requestId);
}

async function videoReady(file: string) {
  if (!(await stat(file).catch(() => null))?.size) return false;
  // Older runs could leave a partial file at its final name on interruption.
  return ffmpeg(["-loglevel", "error", "-xerror", "-i", file, "-map", "0:v:0", "-f", "null", "-"]).then(() => true, () => false);
}

async function main(secrets: string[]) {
  const { run, output: resume, journal, projectId, videoId, shotIds, routes, bShotIds, bModel, retryUnconfirmed, referenceUrls } = await runArgs(process.argv.slice(2));
  const needsEndImage = routes.includes("A");
  const selected = shotIds.map((id, index) => ({ id, index, shotRoutes: routes.filter((route) => route === "A" || bShotIds.includes(id)) }))
    .filter(({ shotRoutes }) => shotRoutes.length);
  const { shots, ark, fal, hf } = load(projectId, videoId, selected.map(({ id }) => id), run, needsEndImage);
  secrets.push(ark.key ?? "", fal.key ?? "", hf.keyId ?? "", hf.secret ?? "");
  const describe = (error: unknown) => errorMessage(error, secrets);
  if (shots.filter(({ shot }) => shot.hook?.selfie).length > 1) throw new Error("Select at most one selfie shot.");
  const plans = await Promise.all(shots.map(async (s, i) => {
    await Promise.all([s.first, s.video, s.start, ...(needsEndImage ? [s.end] : [])].map(async (file) => {
      const info = await stat(file).catch(() => null);
      if (!info?.isFile() || !info.size) throw new Error(`镜头 ${s.shot.id} 缺少素材：${path.basename(file)}。检查首帧，或重新导出灰模。`);
    }));
    const first = await sharp(s.first).metadata();
    const start = await sharp(s.start).metadata();
    const ratio: Ratio = start.width < start.height ? "9:16" : "16:9";
    const [w, h] = ratio === "9:16" ? [480, 854] : [854, 480];
    if ([first, start].some(({ autoOrient }) => Math.abs((autoOrient.width / autoOrient.height) / (w / h) - 1) > 0.025)) {
      throw new Error(`镜头 ${s.shot.id} 首帧和灰模须使用同一画幅（9:16 或 16:9）。`);
    }
    return { ...s, ratio, w, h, ...selected[i] };
  }));
  const clipCount = plans.reduce((n, s) => n + s.shotRoutes.length, 0);
  const planned = plans.reduce((n, s) => n + (needsEndImage ? s.model.usd : 0) + s.shotRoutes.reduce((sum, route) => sum + videoQuote(route, bModel), 0), 0);
  const routeQuotes = routes.map((route) => `${route} ${money(videoQuote(route, bModel))}/shot`).join(", ");
  console.log(`${needsEndImage ? `${shots.length} end images + ` : ""}${clipCount} silent 480p clips (4s each); ${routeQuotes}; estimate ${money(planned)}, cap ${money(CAP)}.`);
  console.log("Cap is checked before each submit using reserved costs; Higgsfield uses the live quote when available.");
  if (routes.includes("B")) console.log(`Route B: ${bModel}; retimes the entire grey-box camera path to 3s.`);
  console.log("Comparisons align the same path over 4s. Grey-box left, generated clip right.");
  if (shots.some(({ shot }) => shotHasPeople(shot))) {
    console.log("Ark may reject shots containing a human face. No provider substitution or automatic retry.");
  }
  if (!run) {
    console.log("Dry run: no network or spend. Add --yes to authorize generation and temporary provider uploads of the selected assets.");
    return;
  }
  const arkKey = ark.key;
  const bProviders = bShotIds.map((id) => videoSource("B", recordedStep(journal?.events ?? [], { shotId: id, route: "B" }), bModel).provider);
  if ((needsEndImage || bProviders.includes("ark")) && !arkKey) throw new Error("在应用设置中配置方舟 Key。");
  const needsFal = needsEndImage && shots.some((s) => s.model.id !== "sunburst");
  if (needsFal && !fal.key) throw new Error("在应用设置中配置 fal Key（fal 用于首尾帧试验或临时视频上传）。");
  const hfCreds = { keyId: hf.keyId ?? "", secret: hf.secret ?? "" };
  if ((bProviders.includes("higgsfield") || (needsEndImage && shots.some((s) => s.model.id === "sunburst"))) && (!hfCreds.keyId || !hfCreds.secret)) {
    throw new Error("选中的镜头需要 Higgsfield，请在应用设置中配置 Higgsfield Key。");
  }
  const falOptions = { key: fal.key, expiresIn: EXPIRY };
  const output = resume ?? path.join(DATA_DIR, "run-route-test", `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`);
  await mkdir(output, { recursive: true });
  const log: RunJournal = journal ?? { projectId, videoId, shotIds, estimateUsd: planned, capUsd: CAP, trackedUsd: 0, events: [] };
  console.log(`${resume ? "Resuming" : "Outputs"}: ${output}; already tracked ${money(log.trackedUsd)}.`);
  async function record(event: RunEvent) {
    log.trackedUsd += "usd" in event ? event.usd ?? 0 : 0;
    log.events.push(event);
    await writeAtomically(path.join(output, "run.json"), (tmp) => writeFile(tmp, JSON.stringify(log, null, 2)));
  }

  const prepared = [];
  const reservations: { key: StepKey; usd: number }[] = [];
  for (const s of plans) {
    const prefix = path.join(output, `shot-${s.index + 1}`);
    const first = `${prefix}-first.jpg`, reference = `${prefix}-reference.mp4`, greyEnd = `${prefix}-grey-end.png`;
    if (!(await stat(first).catch(() => null))?.size) {
      await writeAtomically(first, (tmp) => sharp(s.first).autoOrient().resize(s.w, s.h, { fit: "contain" }).jpeg({ quality: 92 }).toFile(tmp));
    }
    for (const [source, target] of [[s.start, `${prefix}-grey-start.png`], ...(needsEndImage ? [[s.end, greyEnd]] : [])]) {
      if (!(await stat(target).catch(() => null))?.size) await writeAtomically(target, (tmp) => copyFile(source, tmp));
    }
    if (!await videoReady(reference)) await writeAtomically(reference, (tmp) => prepareRef(s.video, tmp, s.w, s.h));
    const sunburst = s.model.id === "sunburst";
    const imageKey = { shotId: s.shot.id, step: "end-image" } as const;
    const imageState = needsEndImage ? recordedStep(log.events, imageKey) : {};
    let imageUsd: number = (imageState.requestId ? imageState.reservedUsd : undefined) ?? s.model.usd;
    const input = sunburst
      ? { prompt: s.framePrompt, quality: "high", resolution: "2k", aspect_ratio: s.ratio, enhance_prompt: false }
      : { prompt: s.framePrompt, image_size: s.ratio === "9:16" ? "portrait_16_9" : "landscape_16_9", num_images: 1, max_images: 1, enable_safety_checker: true };
    const uploadInputs = async () => {
      const upload = async (file: string, mime: string) => {
        const bytes = await readFile(file);
        return sunburst ? uploadFile(bytes, mime, hfCreds) : uploadToFal(bytes, mime, path.basename(file), falOptions);
      };
      return { ...input, image_urls: [await upload(first, "image/jpeg"), await upload(greyEnd, "image/png")] };
    };
    let quotedInput: Awaited<ReturnType<typeof uploadInputs>> | undefined;
    if (needsEndImage && !imageState.requestId && (imageState.status !== "submitting" || retryUnconfirmed) && sunburst) {
      quotedInput = await uploadInputs();
      const quote = await estimate(s.model.model, quotedInput, hfCreds);
      if (!Number.isFinite(quote.usd) || quote.usd <= 0) throw new Error("Sunburst exact-input dollar quote unavailable.");
      imageUsd = quote.usd;
    }
    const bState = s.shotRoutes.includes("B") ? recordedStep(log.events, { shotId: s.id, route: "B" }) : undefined;
    const bQuote = bState && !bState.requestId && (bState.status !== "submitting" || retryUnconfirmed)
      ? await prepareHiggsfieldB(bModel, s.videoPrompt + B_PROMPT, s.ratio, first, reference, referenceUrls.get(s.id),
        async (file, mime) => uploadFile(await readFile(file), mime, hfCreds),
        (model, payload) => estimate(model, payload, hfCreds,
          (shape) => console.warn(`Higgsfield Route B estimate response shape (values omitted): ${shape}`)))
      : undefined;
    const bUsd = bQuote?.usd ?? bState?.reservedUsd ?? videoQuote("B", bModel);
    reservations.push(...routeReservations(s.id, s.shotRoutes, imageUsd, bUsd));
    prepared.push({ ...s, prefix, first, reference, sunburst, quotedInput, uploadInputs, imageUsd, imageKey, bQuote, bUsd });
  }
  const remaining = () => outstandingBudget(log.events, reservations);
  const checkBudget = () => assertBudget(log.trackedUsd, remaining());
  console.log(`Outstanding reservation: ${money(remaining())}.`);
  if (!resume) {
    checkBudget();
    await record({ status: "ready", reservedUsd: remaining() });
  }

  for (const s of prepared) {
    const id = s.shot.id;
    const endFile = `${s.prefix}-A-end.jpg`;
    if (needsEndImage) {
      const imageState = recordedStep(log.events, s.imageKey);
      const raw = `${s.prefix}-A-end-source`;
      const saveEnd = () => writeAtomically(endFile, (tmp) => sharp(raw).autoOrient().resize(s.w, s.h, { fit: "contain" }).jpeg({ quality: 92 }).toFile(tmp));
      let endReady = await sharp(endFile).stats().then(() => true, () => false);
      if (!endReady && imageState.usd !== undefined && await sharp(raw).stats().then(() => true, () => false)) {
        await saveEnd();
        endReady = true;
      }
      await runStep({
        key: s.imageKey, state: imageState, reservedUsd: s.imageUsd, outputReady: endReady, record, checkBudget,
        retryUnconfirmed, describe,
        prepareSubmit: async () => {
          const input = s.quotedInput ?? await s.uploadInputs();
          return async () => (s.sunburst
            ? await submit(s.model.model, input, randomUUID(), hfCreds)
            : await falSubmitImage(s.model.model, input, falOptions)).request_id;
        },
        poll: (imageId) => poll(() => s.sunburst ? getStatus(imageId, hfCreds) : falGetImage(s.model.model, imageId, fal.key), imageId, describe),
        cost: () => ({ usd: s.imageUsd, pricing: s.sunburst ? "exact-input provider quote; no billed USD in status" : "published per-image price" }),
        save: async (still, imageId) => {
          const stillUrl = still.images?.[0]?.url;
          if (!stillUrl) throw new Error("End-frame generation returned no image.");
          await download(stillUrl, raw);
          await saveEnd();
          if (s.sunburst) await deleteRequest(imageId, hfCreds).catch(() => console.warn(`Could not delete remote image job ${imageId}.`));
        },
      });
    }

    for (const route of s.shotRoutes) {
      const key = { shotId: id, route };
      const state = recordedStep(log.events, key);
      const source = videoSource(route, state, bModel);
      const clip = `${s.prefix}-${route}.mp4`, composite = `${s.prefix}-${route}-compare.mp4`;
      const clipReady = await videoReady(clip);
      await runStep<HfRequest & { tokens?: number }>({
        key, state, source, reservedUsd: route === "A" ? reserveArkA() : s.bUsd,
        reservedPricing: route === "B" ? s.bQuote?.pricing : undefined,
        outputReady: clipReady, record, checkBudget, retryUnconfirmed, describe,
        prepareSubmit: async () => {
          if (route === "B") {
            const input = s.bQuote?.input;
            if (!input) throw new Error("Higgsfield Route B requires a live quote before submitting.");
            return async () => (await submit(bModel, input, randomUUID(), hfCreds)).request_id;
          }
          const first = `data:image/jpeg;base64,${(await readFile(s.first)).toString("base64")}`;
          const end = `data:image/jpeg;base64,${(await readFile(endFile)).toString("base64")}`;
          if (!arkKey) throw new Error("在应用设置中配置方舟 Key。");
          return () => arkSubmitComparison({
            first, end, ratio: s.ratio, prompt: s.videoPrompt + "\nStart and finish at the two supplied images.",
          }, arkKey);
        },
        poll: (taskId) => poll(() => source.provider === "higgsfield"
          ? getStatus(taskId, hfCreds) : arkGetTask(taskId, arkKey), taskId, describe),
        cost: (result) => {
          if (source.provider === "higgsfield") {
            const usd = state.requestId ? state.reservedUsd : s.bQuote?.usd;
            if (usd === undefined) throw new Error(`Missing Higgsfield quote for ${result.request_id}; stopping before further spend.`);
            const pricing = state.requestId ? state.pricing : s.bQuote?.pricing;
            return { usd, pricing: pricing ?? "exact-input Higgsfield quote" };
          }
          if (!result.tokens || !Number.isSafeInteger(result.tokens) || result.tokens <= 0) {
            throw new Error(`Missing Ark billing usage for ${result.request_id}; stopping before further spend.`);
          }
          return { usd: videoActual(route, result.tokens), completionTokens: result.tokens };
        },
        save: async (result, taskId) => {
          if (!result.video?.url) throw new Error(`No clip returned for ${taskId}.`);
          await download(result.video.url, clip);
        },
      });
      if (!clipReady || !await videoReady(composite)) await writeAtomically(composite, (tmp) => compare(s.reference, clip, tmp, s.w, s.h));
    }
  }
  console.log(`Completed routes ${routes.join(",")}: ${clipCount} clips and ${clipCount} comparisons. Tracked total ${money(log.trackedUsd)} (Ark usage converted at ${CNY_PER_USD} CNY/USD; Higgsfield quote/list pricing).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const secrets: string[] = [];
  main(secrets).catch((error: unknown) => {
    console.error(errorMessage(error, secrets));
    if (error instanceof HiggsfieldError) console.error("Check the provider dashboard and run.json before retrying.");
    process.exitCode = 1;
  });
}
