import { addAsset, createProject, deleteProject, detectImageType, MAX_FILE_BYTES } from "@/lib/repo";
import { addProductModel, MAX_MODEL_BYTES } from "@/lib/model-repo";
import { guessGlbOrigin, isEmbeddedGlb } from "@/lib/glb-origin";
import { trialProject } from "@/lib/trial";
import { type NextRequest } from "next/server";
import { TRIAL_COOKIE } from "@/lib/trial-path";

const fail = (error: string, status = 400) => Response.json({ error }, { status });

export async function POST(req: NextRequest) {
  const key = process.env.PD_TRIAL_KEY;
  if (key && req.cookies.get(TRIAL_COOKIE)?.value !== key) return fail("请用完整的试用链接打开，再上传。", 401);
  if (trialProject()) return fail("此试用入口只开放指定产品。", 403);
  if (Number(req.headers.get("content-length")) > MAX_MODEL_BYTES + 64 * 1024) return fail("3D 模型不能超过 300 MB。", 413);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || !file.size) return fail("请选择照片或 GLB 模型。");
  const model = /\.glb$/i.test(file.name);
  if (file.size > (model ? MAX_MODEL_BYTES : MAX_FILE_BYTES)) return fail(model ? "3D 模型不能超过 300 MB。" : "照片不能超过 20 MB。");
  const bytes = Buffer.from(await file.arrayBuffer());
  const type = model ? null : detectImageType(bytes);
  if (model ? !isEmbeddedGlb(bytes) : !type || type.mime === "image/svg+xml") return fail("请选择真实的 JPG、PNG、WebP 照片或内嵌材质的 GLB 模型。");
  const name = file.name.replace(/\.[^.]+$/, "").trim().slice(0, 60) || "新产品";
  const id = createProject(name, "", "product");
  try {
    if (model) {
      addProductModel({ projectId: id, originalName: file.name, bytes, source: guessGlbOrigin(bytes) === "factory" ? "upload" : "fal" });
    } else if (type) {
      addAsset({ projectId: id, kind: "product_photo", angle: "", originalName: file.name.slice(0, 200), bytes, ...type });
    }
    return Response.json({ id });
  } catch {
    deleteProject(id);
    return fail("没能保存产品文件，请重新上传。", 500);
  }
}
