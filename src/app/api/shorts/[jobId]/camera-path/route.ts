import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { assembleCameraFrames, cameraExportRevision, currentCameraExport } from "@/lib/camera-greybox";
import { cameraFrameCount, cameraFrameSize, cleanCameraPath, MAX_CAMERA_BATCH, MAX_CAMERA_UPLOAD, type CameraPath } from "@/lib/camera-path";
import { fileResponse } from "@/lib/file-response";
import { cleanSceneMotion, type MotionTrack } from "@/lib/scene-motion";
import { getShortVideo, saveShortVideo, videoDir } from "@/lib/shorts-repo";

export const runtime = "nodejs";
type Context = { params: Promise<{ jobId: string }> };
const inProgress = new Set<string>();
const error = (message: string, status: number) => Response.json({ error: message }, { status });
const batchPattern = /^\.camera-[a-f0-9-]{36}-[a-f0-9]{64}$/;
const filePattern = /^camera-[a-f0-9-]+-(?:video\.mp4|start\.png|end\.png)$/;
type BatchProgress = { next: number; bytes: number; cameraPath: CameraPath; sceneMotion?: MotionTrack[] };

async function lookup(req: Request, { params }: Context) {
  const { jobId } = await params;
  const query = new URL(req.url).searchParams;
  const v = getShortVideo(jobId);
  if (!v || (process.env.PD_TRIAL_PROJECT && process.env.PD_TRIAL_PROJECT !== v.projectId)) return;
  const s = v.shots.find((shot) => shot.id === query.get("shot"));
  if (s?.layout && s.compFile && s.hook?.scene !== "car") return { v, s, layout: s.layout, query };
}

export async function GET(req: Request, context: Context) {
  const found = await lookup(req, context);
  const type = found?.query.get("file");
  if (!found || (type !== "video" && type !== "start" && type !== "end")) return error("找不到 3D 预览文件，请先导出", 404);
  const { v, s } = found;
  const name = currentCameraExport(v, s)?.[type];
  if (!name || !filePattern.test(name)) return error("找不到 3D 预览文件，请先导出", 404);
  const mime = type === "video" ? "video/mp4" : "image/png";
  return fileResponse(req, path.join(videoDir(v.projectId, v.id), name), mime, {
    "Content-Disposition": `attachment; filename="${name}"`,
    "Content-Security-Policy": "default-src 'none'",
  });
}

export async function POST(req: Request, context: Context) {
  const found = await lookup(req, context);
  if (!found) return error("请先保存这一镜的 3D 构图", 404);
  const { v, s, layout } = found;
  const revision = cameraExportRevision(v, s);
  if (req.headers.get("x-camera-revision") !== revision) return error("镜头已更新，请刷新后再导出", 409);
  const length = Number(req.headers.get("content-length"));
  if (!Number.isSafeInteger(length) || length <= 0 || length > MAX_CAMERA_BATCH) return error("3D 预览文件太大或不完整，请缩短镜头后重新导出", 413);
  if (!req.headers.get("content-type")?.startsWith("multipart/form-data;")) return error("需要上传 PNG 帧", 415);
  const batch = req.headers.get("x-camera-batch") ?? "";
  const offset = Number(req.headers.get("x-camera-offset") ?? NaN);
  const count = cameraFrameCount(s.useSeconds);
  if (!/^[a-f0-9-]{36}$/.test(batch) || !Number.isInteger(offset) || offset < 0 || offset >= count) return error("无法读取这批 3D 预览图片，请重新导出", 400);
  const key = `${v.id}:${s.id}`;
  if (inProgress.has(key)) return error("这一镜正在导出", 409);
  inProgress.add(key);
  const directory = videoDir(v.projectId, v.id);
  const dir = path.join(directory, `.camera-${batch}-${revision}`);
  const manifest = path.join(dir, "progress.json");
  const prefix = `camera-${randomUUID()}`;
  const names = { video: `${prefix}-video.mp4`, start: `${prefix}-start.png`, end: `${prefix}-end.png` };
  let committed = false;
  let ownsBatch = false;
  let keepBatch = false;
  try {
    const data = await req.formData().catch(() => null);
    const frames = data?.getAll("frame");
    const { width, height } = cameraFrameSize(layout.aspect);
    if (!frames?.length || offset + frames.length > count) return error("3D 预览的图片张数不对，请重试", 400);
    let previous: BatchProgress;
    if (offset === 0) {
      const rawPath = data?.get("cameraPath");
      const rawMotion = data?.get("sceneMotion");
      let cameraPath: CameraPath | undefined;
      let sceneMotion: MotionTrack[] | undefined;
      try {
        if (typeof rawPath === "string") cameraPath = cleanCameraPath(JSON.parse(rawPath));
        if (typeof rawMotion === "string") sceneMotion = cleanSceneMotion(JSON.parse(rawMotion));
      } catch {
        return error("无法读取镜头移动设置，请保存构图后重新导出", 400);
      }
      if (!cameraPath || (rawMotion != null && !sceneMotion)) return error("无法读取镜头移动或动作设置，请保存构图后重新导出", 400);
      previous = { next: 0, bytes: 0, cameraPath, sceneMotion };
      await mkdir(directory, { recursive: true });
      await Promise.allSettled((await readdir(directory)).filter((name) => batchPattern.test(name)).map(async (name) => {
        const old = path.join(directory, name);
        if (Date.now() - (await stat(old)).mtimeMs > 60 * 60 * 1000) await rm(old, { recursive: true, force: true });
      }));
      await mkdir(dir);
    } else {
      const stored = await readFile(manifest, "utf8").catch(() => null);
      if (!stored) return error("没收到上一批 3D 预览图片，请重新导出", 409);
      previous = JSON.parse(stored);
      if (previous.next !== offset || !previous.cameraPath) return error("收到的 3D 预览图片顺序不对，请重新导出", 409);
    }
    ownsBatch = true;
    for (const [i, file] of frames.entries()) {
      if (typeof file === "string" || file.type !== "image/png" || !file.size || file.size > width * height * 4 + 64 * 1024) return error("收到的 3D 预览图片无效，请重新导出", 400);
      previous.bytes += file.size;
      if (previous.bytes > MAX_CAMERA_UPLOAD) return error("3D 预览文件太大，请缩短镜头后重新导出", 413);
      const bytes = Buffer.from(await file.arrayBuffer());
      const info = await sharp(bytes, { limitInputPixels: width * height }).metadata().catch(() => null);
      if (info?.format !== "png" || info.width !== width || info.height !== height || (info.pages ?? 1) > 1) return error("3D 预览图片大小不对，请重新导出", 400);
      await writeFile(path.join(dir, `${offset + i}.png`), bytes);
    }
    const next = offset + frames.length;
    if (next < count) {
      await writeFile(manifest, JSON.stringify({ ...previous, next }));
      keepBatch = true;
      return Response.json({ next });
    }
    await assembleCameraFrames(dir, path.join(dir, names.video), count);
    await copyFile(path.join(dir, "0.png"), path.join(directory, names.start));
    await copyFile(path.join(dir, `${count - 1}.png`), path.join(directory, names.end));
    await rename(path.join(dir, names.video), path.join(directory, names.video));
    const latest = await lookup(req, context);
    if (!latest || cameraExportRevision(latest.v, latest.s) !== revision) return error("导出期间镜头已更新，请刷新后重试", 409);
    const old = latest.s.cameraGreybox;
    latest.s.cameraGreybox = { revision, ...names, cameraPath: previous.cameraPath, sceneMotion: previous.sceneMotion };
    saveShortVideo(latest.v);
    committed = true;
    if (old) await Promise.allSettled([old.video, old.start, old.end].filter((filename) => filePattern.test(filename)).map((filename) => rm(path.join(directory, filename), { force: true })));
    return Response.json({ ok: true });
  } catch {
    return error("3D 预览视频未能合成，请重试。仍然失败，请联系管理员检查视频工具", 500);
  } finally {
    inProgress.delete(key);
    await Promise.allSettled([
      ...(ownsBatch && !keepBatch ? [rm(dir, { recursive: true, force: true })] : []),
      ...(!committed ? Object.values(names).map((filename) => rm(path.join(directory, filename), { force: true })) : []),
    ]);
  }
}
