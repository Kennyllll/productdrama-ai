// 视频检查的问题都写成「第 X 秒起：…」。成片只用 [trimStart, trimStart + useSeconds)：问题落在这段以外就不算；挪起点或缩短能避开就直接改好
import { isFilmerHandIssue } from "@/lib/shorts-operator";
import { isPresentationIssue } from "@/lib/shorts-set";

export type TrimAdvice = { trimStart: number; useSeconds: number; keep: string[]; cut: string[]; note: string };

/** 缩短后至少留这么多秒，再短就不像一个镜头了 */
export const MIN_USE_SECONDS = 1.5;

const fmt = (x: number) => String(Math.round(x * 10) / 10);

export function issueStart(text: string): number | null {
  const m = text.match(/第\s*(\d+(?:\.\d+)?)\s*秒/);
  return m ? Number(m[1]) : null;
}

/** hookCut：开头切镜的时间点，缩短后也要留在切点后 0.3 秒以上 */
export function trimAdvice(issues: string[], s: { trimStart: number; useSeconds: number; genSeconds: number; hookCut?: number }): TrimAdvice {
  const t0 = s.trimStart || 0;
  const use = s.useSeconds;
  const none: TrimAdvice = { trimStart: t0, useSeconds: use, keep: issues, cut: [], note: "" };
  const times = issues.map(issueStart);
  if (!issues.length || issues.some((x) => isFilmerHandIssue(x) || isPresentationIssue(x)) || times.some((t) => t === null)) return none;
  const first = Math.min(...(times as number[]));
  if (first >= t0 + use) return { ...none, keep: [], cut: issues, note: `问题都在第 ${fmt(t0 + use)} 秒以后，成片只用 ${fmt(t0)}–${fmt(t0 + use)} 秒，已经剪掉` };
  if (first >= use) return { ...none, trimStart: 0, keep: [], cut: issues, note: `已自动改成用 0–${fmt(use)} 秒，避开第 ${fmt(first)} 秒起的问题` };
  const can = Math.floor(first * 2) / 2;
  const minUse = Math.max(MIN_USE_SECONDS, s.hookCut ? s.hookCut + 0.3 : 0);
  if (can >= minUse) return { trimStart: 0, useSeconds: can, keep: [], cut: issues, note: `已自动改成只用前 ${fmt(can)} 秒（原来 ${fmt(use)} 秒），避开第 ${fmt(first)} 秒起的问题` };
  return none;
}

/** 只说字标字母变了的问题（同一条里还提到别的零件或人，就不算） */
export const isLogoIssue = (x: string) => /字标|logo/i.test(x) && !isPresentationIssue(x) && !/车把|轮|筐|座|靠背|脚踏|推杆|车架变|断|缺|手|脸|人/.test(x);

type Check = { pass: boolean; issues: string[]; cut?: string[]; note?: string; before?: { useSeconds: number; trimStart: number } };
/** 字标已经贴回首帧里正确的样子：只为字标剪掉的秒数还回来，按剩下的问题重算 */
export function afterLogoLock<C extends Check>(c: C, s: { trimStart: number; useSeconds: number; genSeconds: number; hookCut?: number }): { check: C; trimStart: number; useSeconds: number } | null {
  const all = [...c.issues, ...(c.cut ?? [])];
  if (!all.some(isLogoIssue)) return null;
  const base = c.before ?? { useSeconds: s.useSeconds, trimStart: s.trimStart };
  const a = trimAdvice(all.filter((x) => !isLogoIssue(x)), { ...s, ...base });
  const note = `字标变了的地方已经贴回首帧里正确的字标，不再为字标剪短${a.note ? `；${a.note}` : ""}`;
  return { check: { ...c, pass: !a.keep.length, issues: a.keep, cut: a.cut.length ? a.cut : undefined, note, before: c.before ?? (a.cut.length ? base : undefined) }, trimStart: a.trimStart, useSeconds: a.useSeconds };
}
