// 没保存过的镜头：平台一次按固定顺序摆好，服务端算完交给 3D 页，3D 页打开时不再各自改一遍。
// 顺序：人（推车 / 握车把 / 扶车 / 不撞车）→ 骑车要露脸就转车头 → 机位按人拉开 → 拍到要看表情的头 → 产品太小再放大 → 最后按定下的机位挪开挡镜头的道具
import type { SetLayout } from "@/lib/production-repo";
import type { ProductRig } from "@/lib/figures";
import type { SceneItem } from "@/lib/shorts-scenes";
import { normalizeStage } from "@/lib/stage-rules";
import { FACE_RE, faceFix, fitPeople, lowerProductFrame, productView, sideCam } from "@/lib/shorts-set";
import { camProblems, fitHeads, fitProduct, moveProps, type CamScene } from "@/lib/brain-camera";

export interface AutoStageOpts {
  rig: ProductRig;
  /** 这一镜场地里的物件（已按节日筛过） */
  items: SceneItem[];
  members: { id: string; name: string }[];
  len: number;
  width?: number;
  height?: number;
  close: boolean;
  backCam: boolean;
  noProduct: boolean;
  keepStoryPose?: boolean;
}
export interface AutoStage {
  layout: SetLayout;
  /** 挪开的道具（3D 页打开时套上，保存时存成场地新版本） */
  moves: { id: string; x: number; y: number }[];
  notes: string[];
}

const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

export function normLayout(l: SetLayout, o: Pick<AutoStageOpts, "rig" | "items" | "members" | "len" | "keepStoryPose">): { layout: SetLayout; notes: string[] } {
  const notes: string[] = [];
  const pose = { figures: l.figures ?? [], bike: l.bike, bikeYaw: l.bikeYaw ?? 0, bikeLift: l.bikeLift ?? 0, bikePitch: l.bikePitch ?? 0, bikeRoll: l.bikeRoll ?? 0, bikeGround: l.bikeGround ?? 0 };
  const r = normalizeStage(pose, o.rig, o.items, [l.camPos[0], l.camPos[1]], o.members, o.len, o.keepStoryPose);
  notes.push(...r.notes);
  return { layout: { ...l, ...r.doc, figures: r.doc.figures }, notes };
}

export function autoStage(l0: SetLayout, o: AutoStageOpts): AutoStage {
  const notes: string[] = [];
  const norm = (l: SetLayout): SetLayout => {
    const r = normLayout(l, o);
    for (const n of r.notes) if (!notes.includes(n)) notes.push(n);
    return r.layout;
  };
  let l = norm(l0);
  if (l.bike && !o.noProduct) {
    const fx = faceFix(productView(l), o.backCam, l.figures ?? []);
    if (fx === "turn") {
      l = norm({ ...l, bikeYaw: Math.round(wrap((l.bikeYaw ?? 0) + 180)) });
      notes.push("骑车的人写了表情：车头已转向镜头");
    } else if (fx === "side") {
      l = { ...l, ...sideCam(l) };
      notes.push("机位栏写了从后面拍，骑车的人要露脸：机位挪到车的侧面稍偏后");
    }
  }
  l = fitPeople(l, o.len, o.items);
  const scene = (items: SceneItem[]): CamScene => ({
    bike: o.noProduct ? undefined : l.bike,
    bikeYaw: l.bikeYaw ?? 0,
    len: o.len,
    h: Math.max(0.4, o.rig.gripY ?? 0.6),
    items,
    close: o.close,
    people: (l.figures ?? []).map((f, k) => ({ id: f.id, face: FACE_RE.test(f.action ?? ""), name: o.members.find((m) => m.id === f.memberId)?.name ?? `人偶${k + 1}`, x: (l.bike?.[0] ?? 0) + (f.onProduct ? 0 : f.dx), y: (l.bike?.[1] ?? 0) + (f.onProduct ? 0 : f.dy), h: f.h ?? (f.kind === "adult" ? 1.7 : 1) })),
  });
  const cam = () => ({ camPos: l.camPos, lookAt: l.lookAt, lens: l.lens });
  if (camProblems(cam(), scene(o.items)).some((p) => p.heads)) {
    const r = fitHeads(cam(), scene(o.items));
    if (r) {
      l = { ...l, ...r.cam };
      notes.push(r.note);
    }
  }
  if (!o.noProduct && camProblems(cam(), scene(o.items)).some((p) => p.small)) {
    const r = fitProduct(cam(), scene(o.items));
    if (r) {
      l = { ...l, ...r.cam };
      notes.push(`产品放大：${r.note}`);
    }
  }
  // 机位定了以后再过一遍人（推车的人按机位站到不挡镜头的一侧），和 3D 页打开时算的一样
  l = norm(l);
  if (!o.noProduct && !o.close) l = lowerProductFrame(l, o.len, o.height ?? o.rig.gripY, o.width);
  const m = moveProps(cam(), scene(o.items));
  if (m) notes.push(m.note);
  return { layout: l, moves: m?.moves ?? [], notes };
}
