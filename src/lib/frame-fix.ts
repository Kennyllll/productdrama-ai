/** 首帧检查没过：把每条问题分成「视频里会做的动作」「首帧比 3D 拍得更全」「要重出」，一键解决按这个走 */
import { isFilmerHandIssue } from "@/lib/shorts-operator";
import { isUnscriptedPropIssue } from "@/lib/short-props";
import { isPresentationIssue } from "@/lib/shorts-set";

const MOTION = /(鼓掌|拍手|挥手|招手|欢呼|跳起|跳跃|奔跑|跑向|走向|走过来|往前骑|骑过来|骑向|转身|拥抱|点头|摇头)/;
const NOT = /(没有|没在|未|并未|不是在)/;
const POSE = /(车把|脚踏|座椅|靠背|握|手碰|踩)/;
const MORE = /(完整露出|拍全了|露出了?完整|没有按\s*3D.{0,12}裁|没有被.{0,8}裁)/;

export type FixKind = "motion" | "more" | "redo";

export function issueKind(x: string): FixKind {
  if (isFilmerHandIssue(x) || isUnscriptedPropIssue(x) || isPresentationIssue(x)) return "redo";
  if (MORE.test(x)) return "more";
  if (MOTION.test(x) && NOT.test(x) && !POSE.test(x)) return "motion";
  return "redo";
}

export function frameFixPlan(fc: { issues: string[]; product?: string[] }): { ignore: { issue: string; why: string }[]; redo: string[] } {
  const product = fc.product ?? [];
  const ignore: { issue: string; why: string }[] = [];
  const redo: string[] = [];
  for (const x of fc.issues) {
    const k = product.includes(x) ? "redo" : issueKind(x);
    if (k === "redo") redo.push(x);
    else ignore.push({ issue: x, why: k === "motion" ? "连续动作，视频里会做，首帧不用做" : "首帧把人拍得比 3D 更全，是 3D 构图裁多了，不算首帧的错" });
  }
  for (const x of product) if (!redo.includes(x)) redo.push(x);
  return { ignore, redo };
}
