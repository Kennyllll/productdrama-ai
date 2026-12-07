import fs from "node:fs";
import path from "node:path";

export const dynamic = "force-dynamic";

/** 当前构建的编号（Next 每次构建写一个 BUILD_ID）：页面用来发现平台更新了 */
export function GET() {
  let id = "";
  try {
    id = fs.readFileSync(path.join(process.cwd(), process.env.PD_DIST || ".next", "BUILD_ID"), "utf8").trim();
  } catch {}
  return Response.json({ id }, { headers: { "Cache-Control": "no-store" } });
}
