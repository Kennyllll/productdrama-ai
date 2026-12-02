import type { ProductBibleField } from "@/lib/types";

/** 出图和检查都照着画的两项：确认前必须让 AI 对照实物照 */
export const PHOTO_KEYS = ["geometry", "logo"];

export const needsPhotoCheck = (key: string) => PHOTO_KEYS.includes(key);

/** 一项资料拆成一句一句，逐句对照 */
export const clauses = (v: string) =>
  v
    .split(/[；;。\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

/** 这段文字对照过实物照、对得上（或者就是 AI 按照片改好的那句） */
export function photoChecked(f: ProductBibleField, value = f.value): boolean {
  const c = f.photoCheck;
  const v = value.trim();
  return !!c && !!v && ((c.ok && c.value.trim() === v) || (!!c.fixed && c.fixed.trim() === v));
}

/** 能不能勾「已确认」：不用对照的项、对照过的、原来就确认过且没改的 */
export const canConfirm = (f: ProductBibleField, value: string) =>
  !needsPhotoCheck(f.key) || photoChecked(f, value) || (!f.needsConfirmation && value.trim() === f.value.trim());

export type ClauseVerdict = { verdict: "match" | "wrong" | "unseen"; why: string; fix: string };

/** AI 逐句结果 → 存进资料的对照记录；对不上的句子换成 AI 按照片改的写法 */
export function toPhotoCheck(value: string, verdicts: ClauseVerdict[], at: string): NonNullable<ProductBibleField["photoCheck"]> {
  const cs = clauses(value);
  const bad = cs.flatMap((text, i) => (verdicts[i]?.verdict === "wrong" ? [{ text, why: verdicts[i].why || "照片上不是这样" }] : []));
  const fixed = bad.length ? cs.map((t, i) => (verdicts[i]?.verdict === "wrong" && verdicts[i].fix.trim() ? verdicts[i].fix.trim().replace(/^\[[^\]]*\]\s*/, "").replace(/[；;。]+$/, "") : t)).join("；") : undefined;
  return { value, ok: !bad.length, bad, ...(fixed && fixed !== value ? { fixed } : {}), at };
}
