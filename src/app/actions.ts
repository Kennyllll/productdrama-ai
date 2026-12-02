"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cleanFacts, FACT_KEYS, factsErrors } from "@/lib/ad-compliance";
import { saveAdFacts } from "@/lib/ad-facts-repo";
import { checkAgeRange, formatAge, parseAge } from "@/lib/age-range";
import { MUST_CONFIRM } from "@/lib/product-readiness";
import { emptyBible } from "@/lib/mock/demo";
import fs from "node:fs";
import { assetPath, createProject, deleteProject, findLocalProject, getProduct, listAssets, saveProduct } from "@/lib/repo";
import { canConfirm, clauses, PHOTO_KEYS, toPhotoCheck } from "@/lib/bible-photo-check";
import { listLedger } from "@/lib/production-repo";
import { addLedgerEntry } from "@/lib/shorts-repo";
import { checkBibleClauses, visionReady, withVisionSpend } from "@/lib/vision-qa";
import type { FormState } from "@/lib/types";

const text = (fd: FormData, key: string, max: number) => String(fd.get(key) ?? "").trim().slice(0, max);

export async function createProjectAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const name = text(fd, "name", 60);
  const brand = text(fd, "brand", 60);
  if (!name) return { error: "请先写产品名字，例如：KRIDDO TC003 儿童三轮车" };
  const kind = fd.get("kind") === "product" ? "product" : "series";
  const id = createProject(name, brand, kind);
  revalidatePath("/dashboard");
  redirect(`/projects/${id}/product`);
}

export async function deleteProjectAction(fd: FormData): Promise<void> {
  deleteProject(text(fd, "id", 64));
  revalidatePath("/dashboard");
}

export async function saveProductAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const projectId = text(fd, "projectId", 64);
  if (!findLocalProject(projectId)) return { error: "项目不存在或为示例项目" };

  // 产品资料分几块保存：表单里没有的字段保持原样，不能被空值覆盖
  const old = getProduct(projectId);
  const sellingPoints = !fd.has("sellingPoints") && old ? old.sellingPoints : String(fd.get("sellingPoints") ?? "")
    .split("\n")
    .map((s) => s.trim().slice(0, 100))
    .filter(Boolean)
    .slice(0, 10);

  const age = checkAgeRange(text(fd, "age.min", 8), text(fd, "age.max", 8), text(fd, "age.unit", 4));
  if ("error" in age) return { error: age.error };
  const bible = emptyBible.map((field) => (!fd.has(`bible.${field.key}.value`) && !(field.key === "age" && fd.has("age.min")) && old?.bible.find((b) => b.key === field.key)) || ({
    ...field,
    photoCheck: old?.bible.find((b) => b.key === field.key)?.photoCheck,
    value: field.key === "age" ? (age.range ? formatAge(age.range) : "") : text(fd, `bible.${field.key}.value`, 200),
    needsConfirmation: fd.get(`bible.${field.key}.confirmed`) !== "on",
  }));
  const empty = bible.filter((f) => !f.needsConfirmation && !f.value);
  if (empty.length) return { error: `${empty.map((f) => f.label).join("、")}还没填，不能勾「已确认」` };
  // 关键几何 / Logo 位置：改过或新勾确认的，必须对照过实物照、对得上
  const unchecked = bible.filter((f) => !f.needsConfirmation && !canConfirm(old?.bible.find((b) => b.key === f.key) ?? f, f.value));
  if (unchecked.length) return { error: `${unchecked.map((f) => f.label).join("、")}要先点「对照实物照检查」，对得上才能勾「已确认」` };

  saveProduct(projectId, {
    name: fd.has("name") || !old ? text(fd, "name", 80) : old.name,
    category: fd.has("category") || !old ? text(fd, "category", 80) : old.category,
    rideKind: fd.has("rideKind") ? text(fd, "rideKind", 20) : old?.rideKind,
    symmetric: fd.has("symmetric") ? ((["yes", "no"].includes(text(fd, "symmetric", 3)) ? text(fd, "symmetric", 3) : "") as "yes" | "no" | "") : old?.symmetric,
    sellingPoints,
    bible,
  });
  revalidatePath(`/projects/${projectId}`, "layout");
  return { ok: `已保存到本地数据库（${new Date().toLocaleTimeString("zh-CN", { hour12: false })}）` };
}

const photoAssets = (projectId: string) =>
  listAssets(projectId)
    .filter((a) => (a.kind === "product_photo" || a.kind === "white_photo") && fs.existsSync(assetPath(a)))
    .slice(0, 6);

/** 对照实物照前的审批框数据：几张照片、查哪几项、这个产品已花多少（免费） */
export async function bibleCheckQuoteAction(projectId: string, values: Record<string, string>): Promise<{ error?: string; photos?: number; labels?: string[]; spent?: number }> {
  const p = findLocalProject(projectId) ? getProduct(projectId) : null;
  if (!p) return { error: "项目不存在或为示例项目" };
  if (!visionReady()) return { error: "设置里还没填 Gemini 或 Kimi Key，没法对照" };
  const photos = photoAssets(projectId).length;
  if (!photos) return { error: "还没有实物照，先在第 2 步上传照片" };
  const labels = PHOTO_KEYS.filter((k) => String(values[k] ?? "").trim()).map((k) => emptyBible.find((f) => f.key === k)?.label ?? k);
  if (!labels.length) return { error: "关键几何和 Logo 位置都还没填" };
  return { photos, labels, spent: Math.round(listLedger(projectId).reduce((s, e) => s + e.usd, 0) * 100) / 100 };
}

/** 关键几何 / Logo 位置逐句对照实物照（花钱，前端先弹框）；已确认的对不上就退回待确认 */
export async function checkBiblePhotosAction(projectId: string, values: Record<string, string>): Promise<{ error?: string; bad?: number }> {
  const q = await bibleCheckQuoteAction(projectId, values);
  if (q.error) return { error: q.error };
  const old = getProduct(projectId)!;
  const texts: Record<string, string> = {};
  for (const k of PHOTO_KEYS) if (String(values[k] ?? "").trim()) texts[k] = String(values[k]).trim().slice(0, 200);
  const label = (k: string) => emptyBible.find((f) => f.key === k)?.label ?? k;
  const items = Object.entries(texts).flatMap(([k, t]) => clauses(t).map((text, i) => ({ id: `${k}.${i + 1}`, label: label(k), text })));
  const photos = photoAssets(projectId).map((a) => ({ label: a.angle || "实物照", img: fs.readFileSync(assetPath(a)) }));
  let res: Awaited<ReturnType<typeof withVisionSpend<Awaited<ReturnType<typeof checkBibleClauses>>>>>;
  try {
    res = await withVisionSpend(() => checkBibleClauses({ productName: old.name, items, photos }));
  } catch (e) {
    return { error: `没检查成：${e instanceof Error ? e.message : "未知错误"}` };
  }
  if (res.usd > 0) addLedgerEntry({ projectId, shotCode: "产品资料", kind: "check", model: "kimi-k3.1-pro", usd: Math.round(res.usd * 10000) / 10000, note: "产品资料对照实物照" });
  const at = new Date().toISOString();
  let bad = 0;
  const bible = old.bible.map((f) => {
    const t = texts[f.key];
    if (t === undefined) return f;
    const pc = toPhotoCheck(t, clauses(t).map((_, i) => res.value[`${f.key}.${i + 1}`] ?? { verdict: "unseen" as const, why: "", fix: "" }), at);
    if (pc.fixed) pc.fixed = pc.fixed.slice(0, 200);
    bad += pc.bad.length;
    // 已确认的资料和照片对不上：退回待确认，不再拿去出图和检查
    return { ...f, photoCheck: pc, ...(!pc.ok && f.value.trim() === t ? { needsConfirmation: true } : {}) };
  });
  saveProduct(projectId, { ...old, bible });
  revalidatePath(`/projects/${projectId}`, "layout");
  return { bad };
}

/** 新建短视频旁边直接确认缺的产品细节（主色 / 尺寸 / 年龄），不用跳到产品资料 */
export async function confirmBibleAction(projectId: string, values: Record<string, string>): Promise<{ error?: string }> {
  const old = findLocalProject(projectId) ? getProduct(projectId) : null;
  if (!old) return { error: "项目不存在或为示例项目" };
  const set: Record<string, string> = {};
  for (const [k, raw] of Object.entries(values)) {
    if (!MUST_CONFIRM.includes(k)) continue;
    const v = String(raw ?? "").trim().slice(0, 200);
    const label = emptyBible.find((f) => f.key === k)?.label ?? k;
    if (!v) return { error: `${label}还没填` };
    if (k === "age") {
      const r = parseAge(v);
      if (!r) return { error: "适用年龄写成「2–5 岁」或「18–36 月」这样" };
      set[k] = formatAge(r);
    } else set[k] = v;
  }
  const bible = emptyBible.map((f) => {
    const b = old.bible.find((x) => x.key === f.key) ?? f;
    return f.key in set ? { ...b, value: set[f.key], needsConfirmation: false } : b;
  });
  saveProduct(projectId, { ...old, bible });
  revalidatePath(`/projects/${projectId}`, "layout");
  return {};
}

export async function saveAdFactsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const projectId = text(fd, "projectId", 64);
  if (!findLocalProject(projectId)) return { error: "项目不存在或为示例项目" };
  const facts = cleanFacts(Object.fromEntries(FACT_KEYS.map((k) => [k, text(fd, k, 300)])));
  const errs = Object.values(factsErrors(facts));
  if (errs.length) return { error: errs.join("；") };
  saveAdFacts(projectId, facts);
  revalidatePath(`/projects/${projectId}`, "layout");
  return { ok: "依据已保存" };
}
