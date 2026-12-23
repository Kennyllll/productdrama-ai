import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import Database from "better-sqlite3";
import ffmpegPath from "ffmpeg-static";
import sharp from "sharp";
import { arkGetTask, arkSubmitComparison, arkUsd, CNY_PER_USD } from "@/lib/ark";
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
const EXPIRY = 3600;
const money = (n: number) => `$${n.toFixed(4)}`;
type Route = "A" | "B";
type Ratio = "9:16" | "16:9";
type JobRow = { output_file: string | null; model: string; params: string };
type Setting = { key?: string; keyId?: string; secret?: string };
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

export function videoQuote(route: Route) {
  // Seedance 2.5's 480p 16:9/9:16 pricing table: 854×480, 24 fps, and a reference minimum of 67,253 tokens at 4s output.
  const tokens = 854 * 480 * 24 / 1024 * (4 + (route === "B" ? REF_SECONDS : 0));
  return videoActual(route, route === "B" ? Math.max(67_253, Math.ceil(tokens)) : Math.ceil(tokens));
}

export function videoActual(route: Route, tokens: number) {
  return route === "A" ? arkUsd(tokens) : tokens * 42 / 1e6 / CNY_PER_USD;
}

function reserve(route: Route) {
  // Use the app's wider 480p dimension for headroom and round the dollar allowance up to cents.
  const tokens = Math.ceil(864 * 480 * 24 / 1024 * (4 + (route === "B" ? REF_SECONDS : 0)));
  return Math.ceil(videoActual(route, tokens) * 100) / 100;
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

function load(projectId: string, videoId: string, shotIds: string[], run: boolean) {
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
      const source = active.model === model.model ? active : original.get(projectId, videoId, id, model.model) as JobRow | undefined;
      const oldPrompt = source ? (JSON.parse(source.params) as { prompt?: string }).prompt : undefined;
      const storedPrompt = oldPrompt || shot.framePrompt;
      if (!storedPrompt?.trim()) throw new Error(`镜头 ${id} 没有可复用的首帧提示词。`);
      const endInstruction = "Generate the final frame, NOT the opening frame. Image 1 is the approved opening photo: match its subject, product geometry, logo, room, wardrobe and lighting. Image 2 is the authoritative final composition: match its camera angle, framing and pose. Its grey blocks are guides only; render a natural phone photograph, not a grey-box. Disregard earlier instructions about the opening camera position.";
      const framePrompt = `${endInstruction}\n${storedPrompt.split("\n").filter((line) => !/^Image \d/.test(line)).join("\n")}`.slice(0, model.id === "sunburst" ? 5000 : undefined);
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

async function download(url: string, target: string) {
  if (new URL(url).protocol !== "https:") throw new Error("Provider did not return an HTTPS download.");
  const r = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!r.ok || !r.body) throw new Error(`Download failed (HTTP ${r.status}).`);
  await pipeline(Readable.fromWeb(r.body as NodeReadableStream<Uint8Array>), createWriteStream(target, { flags: "wx" }));
}

async function poll<T extends HfRequest>(get: () => Promise<T>, id: string) {
  const until = Date.now() + 20 * 60_000;
  while (Date.now() < until) {
    const r = await get();
    if (r.status === "completed") return r;
    if (r.status === "failed" || r.status === "nsfw" || r.status === "canceled") {
      throw new Error(`Provider job ${id} ended with status ${r.status}. No retry submitted.`);
    }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  throw new Error(`Provider job ${id} timed out. Check the provider dashboard before retrying.`);
}

async function main() {
  const argv = process.argv.slice(2);
  const run = argv.includes("--yes");
  const [projectId, videoId, ...shotIds] = argv.filter((arg) => arg !== "--yes");
  if (!projectId || !videoId || shotIds.length !== 3 || new Set(shotIds).size !== 3 || [projectId, videoId, ...shotIds].some((id) => id.startsWith("-"))) {
    throw new Error("Usage: npx --no-install tsx scripts/route-ab-test.ts PROJECT_ID VIDEO_ID SHOT_ID_1 SHOT_ID_2 SHOT_ID_3 [--yes]");
  }
  const { shots, ark, fal, hf } = load(projectId, videoId, shotIds, run);
  if (shots.filter(({ shot }) => shot.hook?.selfie).length > 1) throw new Error("Select at most one selfie shot.");
  const plans = await Promise.all(shots.map(async (s) => {
    await Promise.all([s.first, s.video, s.start, s.end].map(async (file) => {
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
    return { ...s, ratio, w, h };
  }));
  const planned = shots.reduce((n, s) => n + s.model.usd + videoQuote("A") + videoQuote("B"), 0);
  console.log(`3 end images + 6 silent 480p clips (4s each); A ${money(videoQuote("A"))}/shot, B ${money(videoQuote("B"))}/shot; estimate ${money(planned)}, cap ${money(CAP)}.`);
  console.log("Cap is checked before each submit using reserved costs; Ark reports final token usage only after generation.");
  console.log("Route B retimes the entire grey-box camera path to 3s; comparisons align the same path over 4s. Grey-box left, generated clip right.");
  if (shots.some(({ shot }) => shotHasPeople(shot))) {
    console.log("Ark may reject shots containing a human face. No provider substitution or automatic retry.");
  }
  if (!run) {
    console.log("Dry run: no network or spend. Add --yes to authorize generation and temporary provider uploads of the selected assets.");
    return;
  }
  if (!ark.key || !fal.key) throw new Error("在应用设置中配置方舟和 fal Key（fal 用于临时视频上传）。");
  const hfCreds = { keyId: hf.keyId ?? "", secret: hf.secret ?? "" };
  if (shots.some((s) => s.model.id === "sunburst") && (!hfCreds.keyId || !hfCreds.secret)) {
    throw new Error("选中的镜头使用 Sunburst，请在应用设置中配置 Higgsfield Key。");
  }
  const falOptions = { key: fal.key, expiresIn: EXPIRY };
  const output = path.join(DATA_DIR, "run-route-test", `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`);
  await mkdir(output, { recursive: true });
  console.log(`Outputs: ${output}`);
  const events: object[] = [];
  let spent = 0;
  async function record(event: object) {
    events.push(event);
    await writeFile(path.join(output, "run.json"), JSON.stringify({ projectId, videoId, shotIds, estimateUsd: planned, capUsd: CAP, trackedUsd: spent, events }, null, 2));
  }

  const prepared = [];
  for (const [i, s] of plans.entries()) {
    const prefix = path.join(output, `shot-${i + 1}`);
    const first = `${prefix}-first.jpg`, reference = `${prefix}-reference.mp4`;
    await sharp(s.first).autoOrient().resize(s.w, s.h, { fit: "contain" }).jpeg({ quality: 92 }).toFile(first);
    await copyFile(s.start, `${prefix}-grey-start.png`);
    await copyFile(s.end, `${prefix}-grey-end.png`);
    await prepareRef(s.video, reference, s.w, s.h);
    const sunburst = s.model.id === "sunburst";
    const imageInput = sunburst
      ? { prompt: s.framePrompt, quality: "high", resolution: "2k", aspect_ratio: s.ratio, enhance_prompt: false }
      : { prompt: s.framePrompt, image_size: s.ratio === "9:16" ? "portrait_16_9" : "landscape_16_9", num_images: 1, max_images: 1, enable_safety_checker: true };
    let imageUsd = s.model.usd as number;
    if (sunburst) {
      const quote = await estimate(s.model.model, imageInput, hfCreds);
      if (!Number.isFinite(quote.usd) || quote.usd <= 0) throw new Error("Sunburst didn't provide a dollar quote; stopping before any paid submission.");
      imageUsd = quote.usd;
    }
    prepared.push({ ...s, prefix, first, reference, sunburst, imageInput, imageUsd });
  }
  let remaining = prepared.reduce((n, s) => n + s.imageUsd + reserve("A") + reserve("B"), 0);
  console.log(`Budget reservation after image pricing: ${money(remaining)}.`);
  assertBudget(spent, remaining);
  const ready = [];
  for (const s of prepared) {
    const firstBytes = await readFile(s.first);
    const firstData = `data:image/jpeg;base64,${firstBytes.toString("base64")}`;
    const videoRef = await uploadToFal(await readFile(s.reference), "video/mp4", "camera-reference.mp4", falOptions);
    const uploadImage = (bytes: Buffer, mime: string, name: string) =>
      s.sunburst ? uploadFile(bytes, mime, hfCreds) : uploadToFal(bytes, mime, name, falOptions);
    const image_urls = [
      await uploadImage(firstBytes, "image/jpeg", "first.jpg"),
      await uploadImage(await readFile(s.end), "image/png", "grey-end.png"),
    ];
    const input = { ...s.imageInput, image_urls };
    if (s.sunburst) {
      const quote = await estimate(s.model.model, input, hfCreds);
      if (!Number.isFinite(quote.usd) || quote.usd <= 0) throw new Error("Sunburst exact-input quote unavailable.");
      remaining += quote.usd - s.imageUsd;
      s.imageUsd = quote.usd;
    }
    assertBudget(spent, remaining);
    ready.push({ ...s, firstData, videoRef, input });
  }
  console.log(`Final reservation before paid submissions: ${money(remaining)}.`);
  await record({ status: "ready", reservedUsd: remaining });

  for (const s of ready) {
    const id = s.shot.id;
    await record({ shotId: id, step: "end-image", status: "submitting", reservedUsd: s.imageUsd });
    const image = s.sunburst ? await submit(s.model.model, s.input, randomUUID(), hfCreds) : await falSubmitImage(s.model.model, s.input, falOptions);
    const imageId = image.request_id;
    await record({ shotId: id, step: "end-image", requestId: imageId });
    const still = await poll(() => s.sunburst ? getStatus(imageId, hfCreds) : falGetImage(s.model.model, imageId, fal.key), imageId);
    spent += s.imageUsd;
    remaining -= s.imageUsd;
    await record({ shotId: id, step: "end-image", requestId: imageId, usd: s.imageUsd, pricing: s.sunburst ? "exact-input provider quote; no billed USD in status" : "published per-image price" });
    const stillUrl = still.images?.[0]?.url;
    if (!stillUrl) throw new Error("End-frame generation returned no image.");
    const endFile = `${s.prefix}-A-end.jpg`;
    const raw = `${s.prefix}-A-end-source`;
    await download(stillUrl, raw);
    if (s.sunburst) await deleteRequest(imageId, hfCreds).catch(() => console.warn(`Could not delete remote image job ${imageId}.`));
    const end = await sharp(raw).autoOrient().resize(s.w, s.h, { fit: "contain" }).jpeg({ quality: 92 }).toBuffer();
    await writeFile(endFile, end, { flag: "wx" });

    for (const route of ["A", "B"] as const) {
      assertBudget(spent, remaining);
      await record({ shotId: id, route, status: "submitting", reservedUsd: reserve(route) });
      const taskId = await arkSubmitComparison({
        first: s.firstData, ratio: s.ratio,
        prompt: s.videoPrompt + (route === "B" ? "\nUse the reference video only for camera movement and timing; follow its whole path over the output duration. Use the reference image for photorealistic appearance. Do not reproduce grey geometry." : "\nStart and finish at the two supplied images."),
        ...(route === "A" ? { end: `data:image/jpeg;base64,${end.toString("base64")}` } : { referenceVideo: s.videoRef }),
      }, ark.key);
      console.log(`Shot ${id} route ${route}: ${taskId}`);
      await record({ shotId: id, route, requestId: taskId });
      const result = await poll(() => arkGetTask(taskId, ark.key), taskId);
      if (!result.tokens || !Number.isSafeInteger(result.tokens) || result.tokens <= 0) throw new Error(`Missing Ark billing usage for ${taskId}; stopping before further spend.`);
      const usd = videoActual(route, result.tokens);
      spent += usd;
      remaining -= reserve(route);
      await record({ shotId: id, route, requestId: taskId, completionTokens: result.tokens, usd });
      if (!result.video?.url) throw new Error(`No clip returned for ${taskId}.`);
      const clip = `${s.prefix}-${route}.mp4`;
      await download(result.video.url, clip);
      await compare(s.reference, clip, `${s.prefix}-${route}-compare.mp4`, s.w, s.h);
      assertBudget(spent, remaining);
    }
  }
  console.log(`Completed: 6 clips and 6 comparisons. Tracked total ${money(spent)} (Ark usage converted at ${CNY_PER_USD} CNY/USD; image quote/list pricing).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    if (error instanceof HiggsfieldError) {
      console.error(`Provider request failed${error.status ? ` (HTTP ${error.status})` : ""}. Check the provider dashboard and run.json before retrying.`);
    } else {
      console.error(error instanceof Error ? error.message : "Route test failed.");
    }
    process.exitCode = 1;
  });
}
