import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import { CAMERA_EXPORT_FPS } from "@/lib/camera-path";
import type { ShortShot, ShortVideo } from "@/lib/shorts";

export function cameraExportRevision(v: ShortVideo, s: ShortShot) {
  const inputs = [s.layout, s.useSeconds, s.hook?.selfie, s.operator, s.scene, s.compFile, v.colorId, v.room];
  return createHash("sha256").update(JSON.stringify(inputs)).digest("hex");
}

export function currentCameraExport(v: ShortVideo, s: ShortShot) {
  return s.cameraGreybox?.revision === cameraExportRevision(v, s) ? s.cameraGreybox : undefined;
}

export async function assembleCameraFrames(dir: string, output: string, count: number) {
  if (!ffmpegPath) throw new Error("找不到 ffmpeg");
  await promisify(execFile)(ffmpegPath, [
    "-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file",
    "-framerate", String(CAMERA_EXPORT_FPS), "-start_number", "0",
    "-i", path.join(dir, "%d.png"), "-frames:v", String(count), "-an",
    "-c:v", "libx264", "-threads", "2", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output,
  ], { timeout: 60_000 });
}
