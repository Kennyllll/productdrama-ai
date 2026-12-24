"use server";

import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { findLocalProject, listAssets } from "@/lib/repo";
import { getColor, listProductModels } from "@/lib/model-repo";
import { trialProject } from "@/lib/trial";
import { createShortVideo, getShortVideo, saveShortVideo } from "@/lib/shorts-repo";
import { MODE_COOKIE } from "@/lib/novice-flow";
import { getFamily } from "@/lib/families-repo";
import { getScene, themedScene } from "@/lib/shorts-scenes-repo";
import { findTheme } from "@/lib/shorts-scenes";
import { findTemplate, VIDEO_USD_PER_SEC, type VideoResolution } from "@/lib/shorts";
import { createFromTemplateAction, saveShortVideoAction } from "@/app/short-actions";
import { draftNoviceShots, type NoviceShot } from "@/lib/novice-draft";

export async function rememberWorkbench(expert: boolean) {
  (await cookies()).set(MODE_COOKIE, expert ? "expert" : "novice", { path: "/", sameSite: "lax", httpOnly: true, maxAge: 31_536_000 });
}

export async function createNoviceDraft(projectId: string, form: {
  title: string; style: string; family: string; scene: string; theme: string; themeText: string;
  color: string; sound: boolean; resolution: VideoResolution; brief: string; shots: NoviceShot[];
}) {
  const only = trialProject();
  const product = (!only || only === projectId) && findLocalProject(projectId);
  if (!product) return { error: "找不到这个产品，请重新选择。" };
  const hasPhoto = listAssets(projectId).some((a) => a.kind === "product_photo" || a.kind === "white_photo");
  if (!hasPhoto && !listProductModels(projectId).some((m) => m.status === "approved")) {
    return { error: "请先上传产品照片或 3D 模型。" };
  }
  const family = form.family ? getFamily(form.family) : null;
  const scene = form.scene ? getScene(form.scene) : null;
  const version = scene?.versions.at(-1);
  const color = form.color ? getColor(form.color) : null;
  const theme = findTheme(form.theme).id;
  const themeText = theme === "custom" ? form.themeText.trim().slice(0, 300) : "";
  if (form.family && !family) return { error: "找不到这个家庭，请重新选择。" };
  if (form.scene && (!scene || !version)) return { error: "找不到这个场地，请重新选择。" };
  if (form.color && color?.projectId !== projectId) return { error: "找不到这个颜色款，请重新选择。" };
  if (theme === "custom" && !themeText) return { error: "请写明自定义场合。" };
  const families = family ? { 1: family.id } : undefined;
  const title = form.title.trim().slice(0, 60);
  const resolution = Object.hasOwn(VIDEO_USD_PER_SEC, form.resolution) ? form.resolution : undefined;
  if (form.style.startsWith("tpl:")) {
    const copied = await createFromTemplateAction(projectId, form.style.slice(4), title, theme, themeText, families);
    if (!copied.result) return { error: copied.error ?? "模板没能复制，请重新选择。" };
    const updated = await saveShortVideoAction(copied.result, { colorId: color?.id, resolution, sound: form.sound, brief: form.brief });
    return { id: copied.result, error: updated.error };
  }
  let shots;
  try { shots = draftNoviceShots(form.shots, () => randomUUID().slice(0, 8)); }
  catch (e) { return { error: e instanceof Error ? e.message : "请检查镜头内容。" }; }
  const template = findTemplate(form.style);
  if (template.needsPackaging && !listAssets(projectId).some((a) => a.kind === "packaging_photo")) return { error: "开箱需要真实包装照。请去产品资料上传，或换一种拍法。" };
  const id = createShortVideo(projectId, title || `${product.name} · 新短片`, template.id, { theme, themeText });
  const video = getShortVideo(id)!;
  video.studioProductOnly = !family && !scene;
  video.families = families;
  video.colorId = color?.id;
  video.sound = form.sound === true;
  video.resolution = resolution ?? video.resolution;
  video.brief = form.brief.trim().slice(0, 1000);
  video.shots = shots;
  if (scene && version) {
    const binding = themedScene(scene, version.v, theme, themeText);
    for (const shot of shots) {
      shot.scene = binding;
      shot.scenePinned = true;
    }
  }
  saveShortVideo(video);
  return { id };
}
