"use server";

import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { findLocalProject, listAssets } from "@/lib/repo";
import { listProductModels } from "@/lib/model-repo";
import { trialProject } from "@/lib/trial";
import { createShortVideo, getShortVideo, saveShortVideo } from "@/lib/shorts-repo";
import { MODE_COOKIE } from "@/lib/novice-flow";

export async function rememberWorkbench(expert: boolean) {
  (await cookies()).set(MODE_COOKIE, expert ? "expert" : "novice", { path: "/", sameSite: "lax", httpOnly: true, maxAge: 31_536_000 });
}

export async function createNoviceDraft(projectId: string) {
  const only = trialProject();
  const product = (!only || only === projectId) && findLocalProject(projectId);
  if (!product) return { error: "找不到这个产品，请重新选择。" };
  const hasPhoto = listAssets(projectId).some((a) => a.kind === "product_photo" || a.kind === "white_photo");
  if (!hasPhoto && !listProductModels(projectId).some((m) => m.status === "approved")) {
    return { error: "请先上传产品照片或 3D 模型。" };
  }
  const id = createShortVideo(projectId, `${product.name} · 新短片`, "cinematic");
  const video = getShortVideo(id)!;
  video.studioProductOnly = true;
  video.shots = [{
    id: randomUUID().slice(0, 8), beat: "产品展示", description: "从不同角度展示产品全貌，保持产品清楚可见。",
    camera: "全景，固定机位", caption: "", productNote: "展示完整产品", compositeNote: "",
    useSeconds: 4, genSeconds: 4, trimStart: 0, framePrompt: "", motionPrompt: "", stage: "draft",
    layout: null, compFile: null, frameJobId: null, videoJobId: null, checkNote: "",
  }];
  saveShortVideo(video);
  return { id };
}
