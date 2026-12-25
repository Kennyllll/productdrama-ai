// 生成前自查：文字 / 人偶动作栏和 3D 对不上的地方（免费，不调 AI）。审批框里列出来，用户确认后才能花钱。
import type { SetLayout } from "@/lib/production-repo";
import { figureDims, figuresOf, type ProductRig } from "@/lib/figures";
import type { Conflict, ShortShot } from "@/lib/shorts";
import { figureInFrame, handContacts } from "@/lib/shorts-blocking";
import { holdHasContact, HOLD_OPTIONS } from "@/lib/novice-holds";
import { BACK_CAM, FACE_RE, productView } from "@/lib/shorts-set";
import { stripNeg } from "@/lib/shorts-sync";
import { adultTooClose, GRIP_RE as GRIP, gripCount, gripHandlebar, gripsBoth, SEAT_RE as SEAT, touchSeat, type StagePose } from "@/lib/stage-rules";

const RIDE_EN = /\b(?:rid(?:e|es|ing)\b|straddl\w*|astride|seated on|sit(?:s|ting)? on (?:the |its |a )?(?:bike|seat|saddle|product|balance))/i;
const RIDE_ZH = /骑|跨坐|跨在|坐在(?:车|平衡车|座)/;
const HANDLE = /车把|把手|握把|handlebar/i;
const neg = (t: string) => stripNeg(t).replace(/(?:不|别|没)(?:要|是|能|在|有)?(?:骑|跨|坐|蹲)[^，。；,.;]*/g, " ");

export function promptConflicts(s: Pick<ShortShot, "layout" | "description" | "framePrompt" | "motionPrompt"> & { camera?: string }, rig: ProductRig | null | undefined): Conflict[] {
  const l: SetLayout | null = s.layout;
  if (!l) return [];
  const figs = figuresOf(l);
  const out: Conflict[] = [];
  const text = (msg: string) => out.push({ msg, fix: "text" });
  const riding = figs.some((f) => f.onProduct && l.bike);
  if (!riding && l.bike) {
    for (const [name, t] of [["画面描述", s.description], ["画面细节", s.framePrompt], ["运动提示词", s.motionPrompt]] as const) {
      const x = neg(t ?? "");
      const m = x.match(RIDE_EN) ?? x.match(RIDE_ZH);
      if (m) text(`「${name}」里写了「${m[0]}」，3D 里没有人坐在产品上：模型可能画成骑车`);
    }
  }
  // 首帧里已经坐好：运动提示词再写「放进座椅 / 抱上车」，视频开头会跳回没坐上的样子
  if (riding) {
    const m = neg(s.motionPrompt ?? "").match(/\b(?:lower|lift|put|place|set)s?\b[^,.;]{0,30}\b(?:into|onto|on to|in) the (?:seat|saddle|product|tricycle|bike)|\bclimb\w*\s+(?:on|into|onto)\b|放进|抱上|坐进去|坐上去|爬上/i);
    if (m) out.push({ msg: `「运动提示词」写了「${m[0]}」，可首帧里人已经坐在车上：视频开头会跳回没坐上的样子`, fix: "text", field: "motionPrompt" });
  }
  const view = l.bike ? productView(l)?.kind : undefined;
  // 从后面拍不到脸：出图 AI 会自己把车转过来让脸朝镜头，车头就和 3D 反了。机位栏写了从后面拍也一样拦
  if (view === "rear" || view === "rear34") {
    const k = figs.findIndex((f) => f.onProduct && FACE_RE.test(`${neg(f.action ?? "")} ${neg(s.description ?? "")}`));
    const w = (`${figs[k]?.action ?? ""} ${s.description ?? ""}`.match(FACE_RE) ?? [""])[0];
    if (k >= 0)
      out.push({
        msg: BACK_CAM.test(s.camera ?? "")
          ? `机位栏写了从后面拍，人偶${k + 1}却写了「${w}」：从后面拍不到脸，出图会把车转过来、车头画反。打开 3D 页会把机位挪到车的侧面`
          : `人偶${k + 1}写了表情（${w}），镜头却在车后面，只拍到后背：把车头转向镜头`,
        fix: "3d",
        fig: figs[k].id,
      });
  }
  // 推车 / 扶车时人偶标的是「扶着」，但臀部被拉低成半蹲：也算蹲
  const crouched = (f: (typeof figs)[number]) => {
    if (f.pose === "crouch") return true;
    const d = figureDims(f.kind, f.h);
    const hip = f.custom?.hip?.[1];
    return hip !== undefined && hip < 0.7 * (d.thigh + d.shin + d.ankle);
  };
  figs.forEach((f, k) => {
    const who = `人偶${k + 1}·${f.kind === "adult" ? "大人" : "小孩"}`;
    const a = neg(f.action ?? "");
    // 「看着 Leo 骑着车过来」：骑的是别人
    const own = a.replace(/(?:看着|望着|盯着|看)[^，,。；;]*/g, "");
    const ride = f.onProduct && !!l.bike;
    const fig = (msg: string) => out.push({ msg, fix: "3d", fig: f.id });
    // 人在画面外、手也没碰到车，动作栏却写了在做事：出图要么把人硬塞进来，要么跟 3D 对不上
    if (!ride && (f.action ?? "").trim() && !figureInFrame(f, l) && !(rig && handContacts(f, l, rig).some(Boolean)))
      out.push({ msg: `${who}写了动作「${(f.action ?? "").slice(0, 30)}」，从镜头看却在画面外：打开 3D 页，把这个人挪进画面或换个机位`, fix: "3d" });
    if (!ride && RIDE_ZH.test(own)) fig(`${who}的动作写「${f.action}」，3D 里没在产品上`);
    // 「滑向站在车道另一头的 Emily」：站的是别人
    if (ride && /站|蹲/.test(own.replace(/[站蹲]在[^，,。；;]*?的/g, ""))) fig(`${who}的动作写「${f.action}」，3D 里是坐在产品上`);
    if (!ride && l.bike && adultTooClose(f, l as unknown as StagePose, [l.camPos[0], l.camPos[1]]) && crouched(f)) fig(`${who}蹲得离车太近，从镜头看身体和车叠在一起，像大人骑童车：点一键修复挪人，或打开 3D 页让平台自动转机位`);
    if (!ride && /蹲/.test(a) && !crouched(f)) fig(`${who}的动作写了蹲，3D 人偶不是蹲姿`);
    if (!ride && /坐/.test(a) && !RIDE_ZH.test(a) && f.pose !== "sit") fig(`${who}的动作写了坐，3D 人偶不是坐姿`);
    if (!ride && rig && l.bike) {
      if (f.bikeHold) {
        if (!holdHasContact(f, l as unknown as StagePose, rig)) fig(`${who}的动作写扶车，3D 里的手没有碰到所选位置`);
        return;
      }
      const grips = gripCount(f, l as unknown as StagePose, rig);
      if ((GRIP.test(a) || GRIP.test(f.actionEn ?? "")) && grips < (gripsBoth(f) ? 2 : 1)) fig(`${who}的动作写扶车把，3D 里手没碰到车把`);
      else if ((SEAT.test(a) || SEAT.test(f.actionEn ?? "")) && !handContacts(f, l, rig).includes("seat")) fig(`${who}的动作写扶车座，3D 里手没碰到车座`);
      if (grips && !HANDLE.test(a) && !/扶|握|推/.test(a)) fig(`${who}在 3D 里手放在车把上，动作栏没写${f.action ? "" : "（动作栏是空的）"}`);
    }
  });
  return out;
}

/** 3D 做得到的动作（给 AI 写错的动作兜底）：骑车的坐座椅握车把，旁边的人按姿势站 / 蹲 / 坐着看 */
export function safeAction(f: ReturnType<typeof figuresOf>[number], l: SetLayout, rig: ProductRig | null | undefined): { action: string; actionEn: string } {
  if (f.bikeHold && rig && holdHasContact(f, l as unknown as StagePose, rig)) return { action: HOLD_OPTIONS[f.bikeHold].label, actionEn: HOLD_OPTIONS[f.bikeHold].en };
  if (f.onProduct && l.bike)
    return rig?.footY !== undefined
      ? { action: "坐在座椅上，双手握车把，双脚踩在脚踏上", actionEn: "sitting on the saddle, both hands on the handlebar grips, both feet on the pedals" }
      : { action: "坐在座椅上，双手握车把", actionEn: "sitting on the saddle, both hands on the handlebar grips" };
  const kid = figuresOf(l).some((x) => x.id !== f.id && x.kind === "child");
  const at = kid ? ["看着孩子", "watching the child"] : ["看着车", "looking at the product"];
  const grips = rig && l.bike ? handContacts(f, l, rig).includes("grip") : false;
  if (grips) return { action: "站在车旁，一只手扶着车把", actionEn: "standing beside the product, one hand on the handlebar" };
  if (f.pose === "crouch") return { action: `蹲在车旁${at[0]}`, actionEn: `crouching beside the product, ${at[1]}` };
  if (f.pose === "sit") return { action: `坐着${at[0]}`, actionEn: `sitting, ${at[1]}` };
  return { action: `站在车旁${at[0]}`, actionEn: `standing beside the product, ${at[1]}` };
}

/** 人偶动作栏写了 3D 做不到的（AI 写的扶车把、骑车等），换成做得到的；返回改了什么，给人看 */
export function fitFigureActions(l: SetLayout | null, rig: ProductRig | null | undefined): string[] {
  if (!l?.figures?.length) return [];
  const check = () => promptConflicts({ layout: l, description: "", framePrompt: "", motionPrompt: "" }, rig).filter((c) => c.fix === "3d" && c.fig);
  const notes: string[] = [];
  // 先改 3D、不动文字：表情镜头拍到后背就转车头；写了蹲 / 坐就换姿势（动作文字是用户的创意，不改）
  if (l.bike && check().some((c) => /只拍到后背/.test(c.msg))) {
    // 转到车头斜 35° 对镜头：脸和车身侧面（字标）都拍得到
    const t = Math.atan2(l.camPos[1] - l.bike[1], l.camPos[0] - l.bike[0]) + (35 * Math.PI) / 180;
    l.bikeYaw = Math.round((Math.atan2(-Math.cos(t), Math.sin(t)) * 180) / Math.PI);
    notes.push("车头转向镜头，拍得到脸");
  }
  l.figures = l.figures.map((f, k) => {
    const a = neg(f.action ?? "");
    const pose = f.onProduct ? null : /蹲/.test(a) && f.pose !== "crouch" ? "crouch" : /坐/.test(a) && !RIDE_ZH.test(a) && f.pose !== "sit" ? "sit" : null;
    if (!pose) return f;
    notes.push(`人偶${k + 1}改成${pose === "crouch" ? "蹲姿" : "坐姿"}，和动作文字一致`);
    return { ...f, pose };
  });
  const bad = new Set(check().map((c) => c.fig));
  let rider = l.figures.some((f) => f.onProduct);
  l.figures = l.figures.map((f, k) => {
    if (!bad.has(f.id)) return f;
    // 孩子写了踩脚踏 / 蹬 / 骑：把他放到车上，动作照原来的（不改成「站在车旁看着」）
    if (l.bike && f.kind === "child" && !f.onProduct && !rider && (RIDE_ZH.test(f.action ?? "") || /脚踏|蹬/.test(f.action ?? ""))) {
      rider = true;
      notes.push(`人偶${k + 1}「${f.action}」要坐在车上才做得到，已放到车上`);
      return { ...f, pose: "ride", onProduct: true, dx: 0, dy: 0, yaw: 0 };
    }
    if (l.bike && rig && !f.onProduct && (GRIP.test(f.action ?? "") || GRIP.test(f.actionEn ?? ""))) {
      notes.push(`人偶${k + 1}「${f.action}」：已站到车把旁边，手放到握把上`);
      return gripHandlebar(l as unknown as StagePose, f, rig, gripsBoth(f), [l.camPos[0], l.camPos[1]]);
    }
    if (l.bike && rig && !f.onProduct && (SEAT.test(f.action ?? "") || SEAT.test(f.actionEn ?? ""))) {
      notes.push(`人偶${k + 1}「${f.action}」：已站到车座旁边（从镜头看不挡车），一只手扶住车座`);
      return touchSeat(l as unknown as StagePose, f, rig, [l.camPos[0], l.camPos[1]]);
    }
    const ok = safeAction(f, l, rig);
    notes.push(`人偶${k + 1}「${f.action || "（空）"}」3D 里做不到，改成「${ok.action}」`);
    return { ...f, ...ok };
  });
  return notes;
}
