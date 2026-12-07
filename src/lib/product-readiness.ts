// 建短视频前产品资料够不够（纯函数）：不够就不让正式建，按钮旁写差什么、去哪补。
import { WHITE_REQUIRED } from "@/lib/fal-catalog";
import type { LocalProduct } from "@/lib/types";

/** 出首帧和写脚本一定要用、照片看不出来的细节 */
export const MUST_CONFIRM = ["color-main", "size", "age"];
/** 标了「可不填」又空着的产品细节：不算没确认 */
export const skippable = (f: { label: string; value: string }) => f.label.includes("可不填") && !f.value.trim();

export interface ProductGap {
  /** 产品资料页第几步 */
  step: 1 | 2 | 4;
  text: string;
  /** 第 4 步没确认的细节：新建短视频旁边直接填，值是已有的或猜出来的建议 */
  fields?: { key: string; label: string; value: string }[];
}

const placeholder = (v: string) => !v.trim() || /^需用户提供/.test(v.trim());

/** 类目或卖点里写过「2–5 岁」：拿来当适用年龄的建议 */
export function guessAge(p: Pick<LocalProduct, "category" | "sellingPoints">): string {
  const m = [p.category, ...p.sellingPoints].join(" ").match(/(\d+(?:\.\d)?)\s*[-–~至到]\s*(\d+(?:\.\d)?)\s*(岁|个月|月)/);
  return m ? `${m[1]}–${m[2]} ${m[3] === "岁" ? "岁" : "月"}` : "";
}

const AGE_BY_KIND: [RegExp, string][] = [
  [/三轮/, "1–3 岁"],
  [/平衡车/, "2–5 岁"],
  [/滑板车/, "3–8 岁"],
  [/自行车|单车/, "3–8 岁"],
];

/** 资料里写过的主色（材质 / 外形描述里的「白色烤漆」之类）拿来当建议 */
export function guessColor(p: Pick<LocalProduct, "bible">): string {
  const of = (k: string) => p.bible.find((f) => f.key === k)?.value ?? "";
  const C = "[白黑红蓝粉绿黄灰银橙紫棕]";
  const m = `${of("material")} ${of("geometry")}`.match(new RegExp(`(${C})色(?:烤漆|车架|车身)`)) ?? of("material").match(new RegExp(`(${C})色`));
  return m ? `${m[1]}色车身` : "";
}

/** 没人填过的细节，平台先猜好；老人看一眼对就点确认 */
export function guessFact(key: string, p: LocalProduct, modelLenCm?: number | null): string {
  if (key === "age") return guessAge(p) || AGE_BY_KIND.find(([re]) => re.test(`${p.category} ${p.name}`))?.[1] || "";
  if (key === "size") return modelLenCm ? `长约 ${Math.round(modelLenCm)} cm（按 3D 模型量的）` : "";
  if (key === "color-main") return guessColor(p);
  return "";
}

export function productGaps(p: LocalProduct | null, whiteAngles: string[], hasModel: boolean, modelLenCm?: number | null): ProductGap[] {
  if (!p) return [{ step: 1, text: "产品资料还没建" }];
  const out: ProductGap[] = [];
  if (!p.name.trim()) out.push({ step: 1, text: "产品名称" });
  const miss = WHITE_REQUIRED.filter((a) => !whiteAngles.includes(a));
  if (!hasModel && miss.length) out.push({ step: 2, text: `${miss.join("、")}照` });
  const todo = p.bible.filter((f) => MUST_CONFIRM.includes(f.key) && (f.needsConfirmation || !f.value.trim()));
  if (todo.length)
    out.push({
      step: 4,
      text: `确认${todo.map((f) => f.label).join("、")}`,
      fields: todo.map((f) => ({ key: f.key, label: f.label, value: !placeholder(f.value) ? f.value : guessFact(f.key, p, modelLenCm) })),
    });
  return out;
}

export const gapsText = (g: ProductGap[]) => `产品资料还差：${g.map((x) => x.text).join("、")}`;
