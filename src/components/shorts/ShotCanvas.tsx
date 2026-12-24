"use client";

import "@xyflow/react/dist/style.css";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  applyNodeChanges,
  type EdgeChange,
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  MarkerType,
  Panel,
  Position,
  ReactFlow,
  type ReactFlowInstance,
  type Connection,
  type Edge,
  type Node,
  type NodeChange,
  type NodeProps,
} from "@xyflow/react";
import { canvasExportAction, canvasLinkAction, pickFrameAction, renderShortAction, saveCanvasAction, type StudioState } from "@/app/short-actions";
import { askConfirm } from "@/components/ConfirmHost";
import { RecoverableImage } from "@/components/RecoverableImage";
import { noviceError } from "@/lib/novice-error";
import { photoUrl } from "@/lib/photo-size";
import type { GenJob, ShortShot, ShortVideo } from "@/lib/shorts";
import { canvasViewportForBounds, cleanSeq, mergeCanvas, nodeId, seqChains, type CanvasFamily, type CanvasNode, type CanvasScene, type CanvasState, type CardStatus } from "@/lib/shorts-canvas";

export type { CanvasFamily, CanvasScene } from "@/lib/shorts-canvas";
interface Props {
  video: ShortVideo;
  jobs: GenJob[];
  initial: CanvasState;
  product: { name: string; img: string | null };
  families: CanvasFamily[];
  scenes: CanvasScene[];
  library: CanvasScene[];
  finalUrl: string | null;
  embedded?: {
    open: (shotId: string) => void;
    openExport: () => void;
    status: Record<string, CardStatus>;
    onResult: (r: { error?: string; result?: StudioState }) => void;
    onExported: () => void;
  };
}

const STAGE: Record<ShortShot["stage"], { text: string; tone: string }> = {
  draft: { text: "下一步：摆 3D", tone: "bg-neutral-700 text-neutral-200" },
  comp_ok: { text: "下一步：出首帧", tone: "bg-amber-400/20 text-amber-200" },
  frame_ready: { text: "下一步：看首帧", tone: "bg-amber-400/20 text-amber-200" },
  frame_ok: { text: "下一步：出视频", tone: "bg-amber-400/20 text-amber-200" },
  video_ready: { text: "下一步：看视频", tone: "bg-amber-400/20 text-amber-200" },
  accepted: { text: "已采用", tone: "bg-emerald-500/20 text-emerald-200" },
};
// 这条视频没选的家庭位（模板带来的）出图时用第 1 家
const slotOf = (fams: CanvasFamily[], s: ShortShot) => (fams.some((f) => f.slot === String(s.family ?? 1)) ? String(s.family ?? 1) : "1");
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const btn = "nodrag rounded-md border border-white/15 bg-white/5 px-2 py-1 text-xs text-neutral-100 hover:bg-white/10 disabled:opacity-40";
const pin = "!h-4 !w-4 !border-2 !border-neutral-900";

interface Ctx {
  video: ShortVideo;
  jobs: GenJob[];
  families: CanvasFamily[];
  scenes: CanvasScene[];
  product: Props["product"];
  finalUrl: string | null;
  order: string;
  busy: boolean;
  embedded?: Props["embedded"];
  branch: (shotId: string) => void;
  pick: (shotId: string, jobId: string) => void;
  setText: (id: string, text: string) => void;
  play: () => void;
  exportChain: () => void;
}
const CanvasCtx = createContext<Ctx | null>(null);
const useCtx = () => useContext(CanvasCtx)!;

// 编号跟镜头页一样：开头也算一镜
const labelOf = (v: ShortVideo, s: ShortShot) => `#${v.shots.indexOf(s) + 1}${s.hook ? ` 开头「${s.hook.name}」` : ""}`;
const done = (jobs: GenJob[], id: string | null | undefined) => !!id && jobs.some((j) => j.id === id && j.status === "completed");
const thumbOf = (v: ShortVideo, s: ShortShot, jobs: GenJob[]) =>
  done(jobs, s.frameJobId) ? `/api/shorts/${s.frameJobId}` : s.compFile ? `/api/shorts/${v.id}?comp=${s.id}&t=${encodeURIComponent(s.compFile)}` : null;
const framesOf = (jobs: GenJob[], shotId: string) => jobs.filter((j) => j.shotId === shotId && j.kind === "frame" && j.status === "completed").sort((a, b) => a.createdAt.localeCompare(b.createdAt));

function Pins({ use = true }: { use?: boolean }) {
  const showLabels = !useCtx().embedded;
  return (
    <>
      <Handle type="target" position={Position.Left} id="start" className={`${pin} !bg-sky-400`} />
      {showLabels ? <span className="pointer-events-none absolute -left-2 top-1/2 -translate-x-full -translate-y-1/2 text-[11px] font-semibold text-sky-300">开头</span> : null}
      <Handle type="source" position={Position.Right} id="end" className={`${pin} !bg-amber-400`} />
      {showLabels ? <span className="pointer-events-none absolute -right-2 top-1/2 translate-x-full -translate-y-1/2 text-[11px] font-semibold text-amber-300">结尾</span> : null}
      {use ? (
        <>
          <Handle type="target" position={Position.Top} id="use" className={`${pin} !bg-neutral-300`} />
          {showLabels ? <span className="pointer-events-none absolute -top-5 left-1/2 ml-3 text-[11px] font-semibold text-neutral-300">素材接这里</span> : null}
        </>
      ) : null}
    </>
  );
}

function ShotNode({ data }: NodeProps<Node<{ shotId: string }>>) {
  const c = useCtx();
  const s = c.video.shots.find((x) => x.id === data.shotId);
  if (!s) return null;
  const img = thumbOf(c.video, s, c.jobs);
  const st = STAGE[s.stage];
  const status = c.embedded?.status[s.id];
  const border = status?.tone === "done" ? "border-emerald-400" : status?.tone === "busy" ? "border-amber-400" : status?.tone === "attention" ? "border-rose-400" : "border-white/15";
  const badge = status?.tone === "done" ? "bg-emerald-500/20 text-emerald-200" : status?.tone === "busy" ? "bg-amber-400/20 text-amber-200" : status?.tone === "attention" ? "bg-rose-500/20 text-rose-200" : "bg-neutral-700 text-neutral-200";
  const n = framesOf(c.jobs, s.id).length;
  const next = {
    draft: ["等构图", "摆好人、产品和镜头后确认构图。", "去确认构图"],
    comp_ok: ["等第一张画面", "构图已确认，可以生成第一张画面。", "生成第一张画面"],
    frame_ready: ["等你检查", "先看第一张画面，没问题再做视频。", "检查第一张画面"],
    frame_ok: ["等视频", "第一张画面已通过检查，可以生成视频。", "生成这一镜的视频"],
    video_ready: ["等你检查", "看视频，合格后点采用。", "看这一镜的视频"],
    accepted: ["已采用", "这段已可用于成片。", "看这一镜的视频"],
  }[s.stage];
  const active = status?.tone === "busy" || !!status?.why;
  return (
    <div className={`relative w-56 rounded-xl border bg-neutral-900 p-2 shadow-xl ${c.embedded ? border : "border-white/15"}`}>
      <Pins />
      <Handle type="source" position={Position.Bottom} id="ver" isConnectable={false} className="!h-2 !w-2 !border-0 !bg-violet-400" />
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-base font-bold text-white">{labelOf(c.video, s)}</span>
        <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] ${c.embedded ? badge : st.tone}`}>
          {c.embedded && status?.tone === "busy" ? <span className="h-3 w-3 animate-spin rounded-full border-2 border-amber-300 border-t-transparent" /> : null}
          {c.embedded ? active ? status?.text : next[0] : st.text}
        </span>
      </div>
      {img ? <RecoverableImage src={photoUrl(img, "card")} loading="lazy" skeleton alt={`${labelOf(c.video, s)} 的画面`} className="h-40 w-full rounded-md bg-neutral-800 object-cover" /> : <div className="flex h-40 items-center justify-center rounded-md bg-neutral-800 text-xs text-neutral-500">还没有画面</div>}
      <p className="mt-1 line-clamp-2 text-xs text-neutral-300">{s.description || s.beat}</p>
      {c.embedded && status?.why ? <p className="mt-1 text-[11px] text-rose-300">{noviceError(status.why, "请打开镜头查看。")}</p> : null}
      {c.embedded && !status?.why ? <p className="mt-1 text-[11px] text-neutral-400">{active ? "做好后会在这里显示。" : next[1]}</p> : null}
      {c.embedded ? (
        <>
          <button
            type="button"
            className={`${btn} mt-2 w-full ${status?.tone === "attention" ? "border-rose-400 bg-rose-500 text-white hover:bg-rose-400" : "border-white/20 bg-neutral-800"}`}
            onClick={() => c.embedded?.open(s.id)}
          >
            {active ? status?.button : next[2]}
          </button>
          {n > 1 ? <details className="nodrag mt-1 text-center text-[11px] text-neutral-400">
            <summary className="cursor-pointer">更多</summary>
            <button type="button" className={btn} onClick={() => c.branch(s.id)}>在画布对比版本（{n}）</button>
          </details> : null}
        </>
      ) : (
        <div className="mt-2 flex gap-1.5">
          <Link href={`/projects/${c.video.projectId}/shorts/${c.video.id}?shot=${s.id}`} className={btn}>
            打开这一镜
          </Link>
          <button type="button" className={btn} onClick={() => c.branch(s.id)} title={n < 2 ? "这一镜只有 1 张首帧" : ""}>
            分版本{n > 1 ? `（${n}）` : ""}
          </button>
        </div>
      )}
    </div>
  );
}

function VersionNode({ data }: NodeProps<Node<{ shotId: string; job: string }>>) {
  const c = useCtx();
  const s = c.video.shots.find((x) => x.id === data.shotId);
  if (!s) return null;
  const k = framesOf(c.jobs, s.id).findIndex((j) => j.id === data.job);
  const cur = s.frameJobId === data.job && s.stage !== "comp_ok";
  return (
    <div className={`relative w-48 rounded-xl border-2 bg-neutral-900 p-2 shadow-xl ${cur ? "border-emerald-400" : "border-violet-400/50"}`}>
      <Pins use={false} />
      <Handle type="target" position={Position.Top} id="ver" isConnectable={false} className="!h-2 !w-2 !border-0 !bg-violet-400" />
      <div className="mb-1 flex items-center justify-between">
        <span className="text-sm font-bold text-white">
          {labelOf(c.video, s)} · 版本 {LETTERS[k] ?? "?"}
        </span>
        {cur ? <span className="rounded bg-emerald-500/20 px-1.5 text-[11px] text-emerald-200">正在用</span> : null}
      </div>
      <RecoverableImage src={photoUrl(`/api/shorts/${data.job}`, "card")} loading="lazy" skeleton alt={`${labelOf(c.video, s)} 的版本 ${LETTERS[k] ?? ""}`} className="h-48 w-full rounded-md bg-neutral-800 object-cover" />
      {!cur ? (
        <button type="button" disabled={c.busy} className={`${btn} mt-2 w-full`} onClick={() => c.pick(s.id, data.job)}>
          用这一版（免费）
        </button>
      ) : null}
    </div>
  );
}

function Res({ title, tone, hint, children }: { title: string; tone: string; hint: string; children: React.ReactNode }) {
  return (
    <div className={`relative w-52 rounded-xl border-2 bg-neutral-900 p-2 shadow-xl ${tone}`}>
      <Handle type="source" position={Position.Right} id="use" className={`${pin} !bg-neutral-200`} />
      <div className="mb-1 text-sm font-bold text-white">{title}</div>
      {children}
      <p className="mt-1 text-[11px] text-neutral-400">{hint}</p>
    </div>
  );
}

function ProductNode() {
  const c = useCtx();
  return (
    <Res title={`产品 · ${c.product.name}`} tone="border-amber-400/60" hint="每一镜都用这个产品，不用拖卡片或连线。">
      {c.product.img ? (
        <RecoverableImage src={photoUrl(c.product.img, "card")} loading="lazy" skeleton alt={`${c.product.name}的实物照`} className="h-28 w-full rounded-md bg-white object-contain" />
      ) : (
        <div className="flex h-28 flex-col items-center justify-center gap-1 rounded-md bg-neutral-800 px-2 text-center text-xs text-neutral-400">
          还没有实物照，出图只能照 3D 模型画
          <Link href={`/projects/${c.video.projectId}/product`} className="nodrag text-amber-300 hover:underline">
            去上传 2–3 张实物照
          </Link>
        </div>
      )}
      {c.product.img ? <Link className={`${btn} mt-2 inline-block`} href={`/projects/${c.video.projectId}/product`}>查看产品资料</Link> : null}
    </Res>
  );
}

function FamilyNode({ data }: NodeProps<Node<{ slot: string }>>) {
  const c = useCtx();
  const f = c.families.find((x) => x.slot === data.slot);
  const assigned = Boolean(f?.members.length);
  return (
    <Res title={`模特家庭 · ${f?.name ?? ""}`} tone="border-sky-400/60" hint="不用连线。想让某一镜换成这家人，把这张卡拖到那一镜上，或从右侧圆点拉线到镜头卡顶部的圆点。">
      <div className="grid grid-cols-3 gap-1">
        {(f?.members ?? []).map((m) => (
          <div key={m.name} className="text-center">
            {m.img ? <RecoverableImage src={photoUrl(m.img, "card")} loading="lazy" skeleton alt={`${m.name}的参考照`} className="aspect-square w-full rounded bg-neutral-800 object-cover" /> : <div className="aspect-square w-full rounded bg-neutral-800" />}
            <div className="truncate text-[11px] text-neutral-300">
              {m.name} {m.age}岁
            </div>
          </div>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-neutral-400">{assigned ? "已选出镜家庭" : "还没有指定出镜家庭"}</p>
      <Link className={`${btn} mt-2 inline-block`} href="/families">{assigned ? "查看家庭资料" : "打开家庭库"}</Link>
    </Res>
  );
}

function SceneNode({ data }: NodeProps<Node<{ sceneId: string }>>) {
  const c = useCtx();
  const sc = c.scenes.find((x) => x.id === data.sceneId);
  const shot = c.video.shots.find((s) => s.scene?.id === data.sceneId) ?? c.video.shots[0];
  return (
    <Res title={`场景 · ${sc?.name ?? ""}`} tone="border-emerald-400/60" hint="不用连线。想让某一镜改用这个场地，把这张卡拖到那一镜上，或从右侧圆点拉线到镜头卡顶部的圆点。">
      {sc?.img ? <RecoverableImage src={photoUrl(sc.img, "card")} loading="lazy" skeleton alt={`${sc.name}的场地照片`} className="h-28 w-full rounded-md bg-neutral-800 object-cover" /> : <div className="flex h-28 items-center justify-center rounded-md bg-neutral-800 text-xs text-neutral-500">还没有场地照片</div>}
      <p className="mt-1 text-[11px] text-neutral-400">{sc?.img ? "场地有参考照片" : "可先使用 3D 场地安排布置"}</p>
      {shot ? <Link className={`${btn} mt-2 inline-block`} href={`/projects/${c.video.projectId}/shorts/${c.video.id}/set?shot=${shot.id}&mode=stage`}>查看场地</Link> : null}
    </Res>
  );
}

function NoteNode({ id, data }: NodeProps<Node<{ text: string }>>) {
  const c = useCtx();
  return (
    <div className="w-48 rounded-lg bg-yellow-200 p-2 shadow-xl">
      <textarea defaultValue={data.text} placeholder="写点什么…" onBlur={(e) => e.target.value !== data.text && c.setText(id, e.target.value)} className="nodrag h-24 w-full resize-none bg-transparent text-sm text-neutral-900 outline-none placeholder:text-neutral-500" />
    </div>
  );
}

function PreviewNode() {
  const c = useCtx();
  if (c.embedded) {
    const shots = c.video.shots.filter((shot) => !shot.endCard && !shot.hook);
    const ready = shots.filter((shot) => shot.stage === "accepted").length;
    return (
      <div className="relative w-56 rounded-xl border-2 border-amber-400 bg-neutral-900 p-3 shadow-xl">
        <div className="text-base font-bold text-white">成片</div>
        <p className="mt-2 text-xs text-neutral-300">{c.finalUrl ? "已导出 · 可播放和下载" : !shots.length ? "等镜头安排好后开始做。" : ready < shots.length ? `等待镜头完成（${ready}/${shots.length}）` : "镜头已做好，等导出。"}</p>
        {c.finalUrl ? (
          <>
            <video controls playsInline className="nodrag mt-2 max-h-64 w-full rounded-md bg-black" src={c.finalUrl} />
            <a href={c.finalUrl} download className="nodrag mt-2 block w-full rounded-md bg-amber-300 px-2 py-1.5 text-center text-sm font-semibold text-neutral-900 hover:bg-amber-200">
              下载成片
            </a>
          </>
        ) : shots.length > 0 && ready === shots.length ? (
          <button type="button" disabled={c.busy} className={`${btn} mt-2 w-full`} onClick={c.exportChain}>{c.busy ? "正在导出…" : "导出成片（免费）"}</button>
        ) : null}
        <details className="nodrag mt-2 text-xs text-neutral-400">
          <summary className="cursor-pointer">更多</summary>
          <div className="mt-2 flex flex-col gap-1">
            <button type="button" className={btn} onClick={c.embedded.openExport}>配乐、导出设置和以前的版本</button>
            <button type="button" className={btn} onClick={c.play}>按连线预览</button>
            <button type="button" disabled={c.busy} className={btn} onClick={c.exportChain}>重新导出（免费）</button>
          </div>
        </details>
      </div>
    );
  }
  return (
    <div className="relative w-56 rounded-xl border-2 border-amber-400 bg-neutral-900 p-3 shadow-xl">
      <div className="text-base font-bold text-white">成片预览</div>
      <p className="mt-1 text-xs text-neutral-300">{c.order || "还没连线：从一张卡的「结尾」拉到下一张的「开头」"}</p>
      <button type="button" className="nodrag mt-2 w-full rounded-md bg-amber-400 px-2 py-1.5 text-sm font-semibold text-neutral-900 hover:bg-amber-300" onClick={c.play}>
        ▶ 按连线播放
      </button>
      <button type="button" disabled={c.busy} className={`${btn} mt-2 w-full py-1.5 text-sm`} onClick={c.exportChain}>
        {c.busy ? "导出中，等一会儿…" : "按连线顺序正式导出（免费）"}
      </button>
      {c.finalUrl ? (
        <a href={c.finalUrl} target="_blank" rel="noreferrer" className={`${btn} mt-2 block text-center`}>
          看已导出的正式成片
        </a>
      ) : null}
    </div>
  );
}

const nodeTypes = { shot: ShotNode, version: VersionNode, product: ProductNode, family: FamilyNode, scene: SceneNode, note: NoteNode, preview: PreviewNode };

interface Clip {
  label: string;
  video?: string;
  img?: string;
  start: number;
  len: number;
}

function Player({ clips, onClose }: { clips: Clip[]; onClose: () => void }) {
  const [i, setI] = useState(0);
  const ref = useRef<HTMLVideoElement>(null);
  const c = clips[i];
  // 只从当前这一段往下走一格：同一段的 timeupdate / ended 会连着触发好几次，不能每次都跳
  const next = useCallback(() => setI((k) => (k === i && k + 1 < clips.length ? k + 1 : k)), [i, clips.length]);
  useEffect(() => {
    if (c && !c.video) {
      const t = setTimeout(next, c.len * 1000);
      return () => clearTimeout(t);
    }
  }, [c, next]);
  if (!c) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80" onClick={onClose}>
      <div className="flex flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
        <div className="text-lg font-semibold text-white">
          {c.label}（{i + 1}/{clips.length}）{!c.video ? " · 还没视频，先放首帧" : ""}
        </div>
        {c.video ? (
          <video
            key={i}
            ref={ref}
            src={c.video}
            autoPlay
            playsInline
            className="h-[70vh] rounded-lg bg-black"
            onLoadedMetadata={(e) => (e.currentTarget.currentTime = c.start)}
            onTimeUpdate={(e) => e.currentTarget.currentTime >= c.start + c.len && next()}
            onEnded={next}
          />
        ) : c.img ? (
          <RecoverableImage src={c.img} alt="当前镜头的预览图" className="h-[70vh] rounded-lg bg-black object-contain" />
        ) : (
          <div className="flex h-[70vh] w-[40vh] items-center justify-center rounded-lg bg-neutral-800 text-neutral-400">还没有画面</div>
        )}
        <div className="flex gap-2">
          <button type="button" className={btn} onClick={() => setI(0)}>
            从头放
          </button>
          <button type="button" className={btn} onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}

export function ShotCanvas(p: Props) {
  const [video, setVideo] = useState(p.video);
  const [jobs, setJobs] = useState(p.jobs);
  const [canvas, setCanvas] = useState(p.initial);
  const [scenes, setScenes] = useState(p.scenes);
  const [msg, setMsg] = useState("");
  const [saved, setSaved] = useState(true);
  const [busy, setBusy] = useState(false);
  const [clips, setClips] = useState<Clip[] | null>(null);
  const [selEdges, setSelEdges] = useState<string[]>([]);
  const [finalUrl, setFinalUrl] = useState(p.finalUrl);
  const isEmbedded = !!p.embedded;
  useEffect(() => {
    if (!isEmbedded) return;
    setVideo(p.video);
    setJobs(p.jobs);
    setFinalUrl(p.finalUrl);
  }, [p.video, p.jobs, p.finalUrl, isEmbedded]);
  const view = useRef({ x: 0, y: 0, zoom: 1 });
  const box = useRef<HTMLDivElement>(null);
  // 新加的卡放在现在看着的地方
  const center = () => {
    const w = box.current?.clientWidth ?? 1200;
    const h = box.current?.clientHeight ?? 700;
    const x = Math.round((w / 2 - view.current.x) / view.current.zoom - 100);
    const y = Math.round((h / 2 - view.current.y) / view.current.zoom - 80);
    // 连着加的卡往右排开一张卡宽，不叠在一起
    let k = 0;
    while (k < 8 && canvas.nodes.some((n) => Math.abs(n.x - (x + k * 220)) < 200 && Math.abs(n.y - y) < 160)) k++;
    return { x: x + k * 220, y };
  };
  const famSlot = (s: ShortShot) => slotOf(p.families, s);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const commit = useCallback(
    (next: CanvasState) => {
      setCanvas(next);
      setSaved(false);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(async () => {
        const r = await saveCanvasAction(video.id, next);
        if (r.error) setMsg(noviceError(r.error, "请再改动画布，重新保存。"));
        else setSaved(true);
      }, 600);
    },
    [video.id],
  );

  const toRf = useCallback(
    (n: CanvasNode): Node => ({
      id: n.id,
      type: n.kind,
      position: { x: n.x, y: n.y },
      deletable: n.kind === "note" || n.kind === "version",
      data: n.kind === "shot" ? { shotId: n.ref } : n.kind === "version" ? { shotId: n.ref, job: n.job } : n.kind === "family" ? { slot: n.ref } : n.kind === "scene" ? { sceneId: n.ref } : n.kind === "note" ? { text: n.text ?? "" } : {},
    }),
    [],
  );
  const [nodes, setNodes] = useState<Node[]>(() => p.initial.nodes.map(toRf));
  useEffect(() => {
    if (!isEmbedded) return;
    const shotIds = p.video.shots.filter((shot) => !shot.hook?.partOf).map((shot) => shot.id);
    const frames = Object.fromEntries(shotIds.map((id) => [id, framesOf(p.jobs, id).map((job) => job.id)]));
    setCanvas((current) => mergeCanvas(current, { shotIds, frames, familySlots: p.families.map((f) => f.slot), sceneIds: p.scenes.map((s) => s.id) }));
  }, [isEmbedded, p.video.shots, p.jobs, p.families, p.scenes]);
  useEffect(() => {
    setNodes((current) => {
      const existing = new Map(current.map((n) => [n.id, n]));
      return canvas.nodes.map((n) => {
        const prev = existing.get(n.id);
        return prev?.dragging ? prev : { ...prev, ...toRf(n) };
      });
    });
  }, [canvas.nodes, toRf]);
  const syncNodes = (next: CanvasState) => setNodes((cur) => next.nodes.map((n) => ({ ...(cur.find((x) => x.id === n.id) ?? {}), ...toRf(n), selected: cur.find((x) => x.id === n.id)?.selected })));

  const update = (fn: (c: CanvasState) => CanvasState) => {
    const next = fn(canvas);
    commit(next);
    syncNodes(next);
  };

  const edges = useMemo<Edge[]>(() => {
    const has = new Set(canvas.nodes.map((n) => n.id));
    const out: Edge[] = canvas.seq.map((e) => ({
      id: `seq:${e.from}->${e.to}`,
      source: e.from,
      sourceHandle: "end",
      target: e.to,
      targetHandle: "start",
      ...(p.embedded ? { markerEnd: { type: MarkerType.ArrowClosed, color: "#fbbf24" } } : {}),
      animated: true,
      style: { stroke: "#fbbf24", strokeWidth: 3 },
    }));
    for (const n of canvas.nodes) {
      const s = n.ref ? video.shots.find((x) => x.id === n.ref) : null;
      if (!s) continue;
      if (n.kind === "version") {
        out.push({ id: `ver:${n.id}`, source: nodeId("shot", s.id), sourceHandle: "ver", target: n.id, targetHandle: "ver", deletable: false, style: { stroke: "#a78bfa", strokeDasharray: "6 4" } });
        continue;
      }
      if (n.kind !== "shot" || p.embedded) continue;
      const use = (src: string, color: string, op = 0.9) => has.has(src) && out.push({ id: `use:${src}->${n.id}`, source: src, sourceHandle: "use", target: n.id, targetHandle: "use", deletable: false, style: { stroke: color, strokeDasharray: "6 5", opacity: op } });
      use("product", "#fbbf24", 0.35);
      use(nodeId("family", slotOf(p.families, s)), "#38bdf8");
      if (s.scene) use(nodeId("scene", s.scene.id), "#34d399");
    }
    return out.map((e) => (selEdges.includes(e.id) ? { ...e, selected: true, style: { ...e.style, strokeWidth: 5, stroke: e.id.startsWith("seq:") ? "#fde68a" : e.style?.stroke } } : e));
  }, [canvas, video, selEdges, p.families, p.embedded]);
  const onEdgesChange = (ch: EdgeChange[]) => {
    for (const c of ch) if (c.type === "select") setSelEdges((cur) => (c.selected ? [...cur.filter((x) => x !== c.id), c.id] : cur.filter((x) => x !== c.id)));
  };

  const shotLabel = (id: string) => {
    const n = canvas.nodes.find((x) => x.id === id);
    const s = video.shots.find((x) => x.id === n?.ref);
    if (!n || !s) return "";
    return n.kind === "version" ? `${labelOf(video, s)}${LETTERS[framesOf(jobs, s.id).findIndex((j) => j.id === n.job)] ?? ""}` : labelOf(video, s);
  };
  const chain = seqChains(canvas)[0] ?? [];
  // 第一眼从左上角的素材卡看起，75% 大小字看得清；其余拖着看或点「适应全部」
  const [firstView] = useState(() => {
    const ns = p.initial.nodes.filter((n) => n.kind !== "note" && n.kind !== "version");
    const x0 = Math.min(...ns.map((n) => n.x));
    const y0 = Math.min(...ns.map((n) => n.y));
    const zoom = 0.75;
    return { x: 40 - x0 * zoom, y: 90 - y0 * zoom, zoom };
  });
  const initializeViewport = (instance: ReactFlowInstance) => {
    const element = box.current;
    if (!p.embedded || !element) return;
    const measured = new Map(instance.getNodes().map((node) => [node.id, node] as const));
    const cards = p.initial.nodes.filter((node) => node.kind !== "note");
    if (!cards.length) return;
    const bounds = cards.reduce(
      (current, node) => {
        const size = measured.get(node.id)?.measured;
        const width = size?.width ?? 230;
        const height = size?.height ?? 330;
        return {
          minX: Math.min(current.minX, node.x),
          minY: Math.min(current.minY, node.y),
          maxX: Math.max(current.maxX, node.x + width),
          maxY: Math.max(current.maxY, node.y + height),
        };
      },
      { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
    );
    const viewport = canvasViewportForBounds(bounds, element.clientWidth, element.clientHeight);
    view.current = viewport;
    void instance.setViewport(viewport);
  };
  const order = chain.map(shotLabel).filter(Boolean).join(" → ");

  const apply = (r: { error?: string; result?: StudioState }, ok: string) => {
    p.embedded?.onResult(r);
    if (r.error) return setMsg(noviceError(r.error));
    if (r.result) {
      setVideo(r.result.video);
      setJobs(r.result.jobs);
    }
    setMsg(ok);
  };

  const ctx: Ctx = {
    video,
    jobs,
    families: p.families,
    scenes,
    product: p.product,
    finalUrl,
    order,
    busy,
    embedded: p.embedded,
    branch: (shotId) => {
      const fs = framesOf(jobs, shotId);
      if (fs.length < 2) {
        if (fs.length === 1 && p.embedded) return setMsg("这一镜只出过 1 张首帧：点「看一看」，在右边再出一张（会先弹价格）");
        if (fs.length === 1) return setMsg("这一镜只出过 1 张首帧，还没有别的版本：点「打开这一镜」再出一张（会先弹价格），出好回来点「分版本」");
        return setMsg("这一镜还没有首帧：先点「看一看」出一张");
      }
      const base = canvas.nodes.find((n) => n.id === nodeId("shot", shotId))!;
      const add = fs.filter((j) => !canvas.nodes.some((n) => n.id === nodeId("version", shotId, j.id)));
      if (!add.length) return setMsg("版本卡都已经在画布上了");
      update((c) => ({ ...c, nodes: [...c.nodes, ...add.map((j, k) => ({ id: nodeId("version", shotId, j.id), kind: "version" as const, ref: shotId, job: j.id, x: base.x + (k - (add.length - 1) / 2) * 230, y: base.y + 380 }))] }));
      setMsg(`分出了 ${add.length} 个版本，并排放在下面：选一个点「用这一版」`);
    },
    pick: async (shotId, jobId) => {
      setBusy(true);
      apply(await pickFrameAction(video.id, shotId, jobId), "已换成这一版首帧（免费）");
      setBusy(false);
    },
    setText: (id, text) => update((c) => ({ ...c, nodes: c.nodes.map((n) => (n.id === id ? { ...n, text: text.slice(0, 500) } : n)) })),
    exportChain: async () => {
      if (!chain.length && !p.embedded) return setMsg("还没连线：从一张镜头卡右边的「结尾」拉到下一张左边的「开头」");
      if (!(await askConfirm(chain.length ? `按 ${order} 的顺序正式导出成片？\n\n免费，在服务器上拼。镜头页里的镜头顺序也会改成这个顺序。` : "按镜头列表顺序导出成片？这一步免费。", "导出"))) return;
      setBusy(true);
      if (timer.current) clearTimeout(timer.current);
      const r = chain.length ? await canvasExportAction(video.id, canvas) : await renderShortAction(video.id);
      setSaved(true);
      apply(r, p.embedded ? "成片导出好了" : "成片导出好了：点「看已导出的正式成片」");
      if (!r.error) {
        setFinalUrl(`/api/shorts/${video.id}?final=1&t=${Date.now()}`);
        p.embedded?.onExported();
      }
      setBusy(false);
    },
    play: () => {
      if (!chain.length) return setMsg("还没连线：从一张镜头卡右边的「结尾」拉到下一张左边的「开头」");
      setClips(
        chain.flatMap((id): Clip[] => {
          const n = canvas.nodes.find((x) => x.id === id);
          const s = video.shots.find((x) => x.id === n?.ref);
          if (!n || !s) return [];
          const len = s.useSeconds || 2;
          const own = n.kind === "shot" || n.job === s.frameJobId;
          if (own && done(jobs, s.videoJobId)) return [{ label: shotLabel(id), video: `/api/shorts/${s.videoJobId}`, start: s.trimStart || 0, len }];
          return [{ label: shotLabel(id), img: n.kind === "version" ? `/api/shorts/${n.job}` : (thumbOf(video, s, jobs) ?? undefined), start: 0, len }];
        }),
      );
    },
  };

  const onNodesChange = (ch: NodeChange[]) => {
    setNodes((cur) => applyNodeChanges(ch, cur));
    const removed = ch.filter((c) => c.type === "remove").map((c) => c.id);
    if (removed.length) update((c) => ({ nodes: c.nodes.filter((n) => !removed.includes(n.id)), seq: c.seq.filter((e) => !removed.includes(e.from) && !removed.includes(e.to)) }));
  };
  const onDragStop = (_: unknown, __: Node, moved: Node[]) => {
    // 素材卡整张拖到镜头卡上 = 连线；素材卡放回原处
    const res = moved.length === 1 ? canvas.nodes.find((n) => n.id === moved[0].id && (n.kind === "family" || n.kind === "scene" || n.kind === "product")) : undefined;
    if (res) {
      const m = moved[0];
      const cx = m.position.x + (m.measured?.width ?? 200) / 2;
      const cy = m.position.y + (m.measured?.height ?? 150) / 2;
      const hit = nodes.find((n) => n.type === "shot" && cx >= n.position.x && cx <= n.position.x + (n.measured?.width ?? 224) && cy >= n.position.y && cy <= n.position.y + (n.measured?.height ?? 300));
      if (hit) {
        syncNodes(canvas);
        return void linkResource(res.id, hit.id);
      }
    }
    const next = { ...canvas, nodes: canvas.nodes.map((n) => {
      const m = moved.find((x) => x.id === n.id);
      return m ? { ...n, x: Math.round(m.position.x), y: Math.round(m.position.y) } : n;
    }) };
    commit(next);
  };
  const kindOf = (id: string) => canvas.nodes.find((n) => n.id === id)?.kind;
  const valid = (c: Connection | Edge) => {
    const a = kindOf(c.source);
    const b = kindOf(c.target);
    if (c.sourceHandle === "end" && c.targetHandle === "start") return (a === "shot" || a === "version") && (b === "shot" || b === "version");
    if (c.sourceHandle === "use" && c.targetHandle === "use") return b === "shot";
    return false;
  };
  const onConnect = async (c: Connection) => {
    if (!valid(c)) return;
    if (c.sourceHandle === "end") {
      const ids = new Set(canvas.nodes.map((n) => n.id));
      return update((s) => ({ ...s, seq: cleanSeq([...s.seq, { from: c.source, to: c.target }], ids) }));
    }
    await linkResource(c.source, c.target);
  };
  const linkResource = async (srcId: string, shotNodeId: string) => {
    const src = canvas.nodes.find((n) => n.id === srcId)!;
    const shot = video.shots.find((x) => x.id === canvas.nodes.find((n) => n.id === shotNodeId)?.ref);
    if (!shot) return;
    if (src.kind === "product") return setMsg("这条视频的每一镜都用这件产品，不用连");
    if (src.kind !== "family" && src.kind !== "scene") return;
    if (src.kind === "family" ? famSlot(shot) === src.ref : shot.scene?.id === src.ref) return setMsg(`${labelOf(video, shot)} 已经在用这张卡了`);
    const name = src.kind === "family" ? `「${p.families.find((f) => f.slot === src.ref)?.name}」家` : `场景「${scenes.find((x) => x.id === src.ref)?.name}」`;
    if (!(await askConfirm(`${labelOf(video, shot)} 改用${name}？\n\n这一镜的 3D 要重新摆（点「开始做」会自动摆，免费）`, "换"))) return;
    setBusy(true);
    apply(await canvasLinkAction(video.id, shot.id, src.kind, src.ref!), `${labelOf(video, shot)} 已改用${name}：点上面「开始做」会自动重新摆 3D`);
    setBusy(false);
  };
  const onEdgesDelete = (del: Edge[]) => {
    const seq = del.filter((e) => e.id.startsWith("seq:"));
    if (seq.length) update((c) => ({ ...c, seq: c.seq.filter((e) => !seq.some((d) => d.source === e.from && d.target === e.to)) }));
  };

  const addNote = () => {
    const id = `note:${Date.now().toString(36)}`;
    update((c) => ({ ...c, nodes: [...c.nodes, { id, kind: "note", ...center(), text: "" }] }));
  };
  const addScene = (sceneId: string) => {
    const sc = p.library.find((x) => x.id === sceneId);
    if (!sc) return;
    setScenes((cur) => (cur.some((x) => x.id === sc.id) ? cur : [...cur, sc]));
    const id = nodeId("scene", sc.id);
    if (canvas.nodes.some((n) => n.id === id)) return setMsg("这个场景已经在画布上了");
    update((c) => ({ ...c, nodes: [...c.nodes, { id, kind: "scene", ref: sc.id, ...center() }] }));
    setMsg(`加了场景卡「${sc.name}」：拉到镜头上，那一镜就用这个场景`);
  };
  const linkInOrder = () => {
    const ids = video.shots.filter((s) => !s.hook?.partOf && !(s.hook && video.shots.filter((x) => x.hook && !x.hook.partOf)[0]?.id !== s.id)).map((s) => nodeId("shot", s.id));
    const all = new Set(canvas.nodes.map((n) => n.id));
    update((c) => ({ ...c, seq: cleanSeq(ids.slice(1).map((to, k) => ({ from: ids[k], to })), all) }));
    setMsg("已按镜头顺序连好，可以拖线改");
  };

  const toolbar = (
    <>
      {!p.embedded ? (
        <Link href={`/projects/${video.projectId}/shorts/${video.id}`} className={btn}>
          ← 回到镜头列表
        </Link>
      ) : null}
      <button type="button" className={btn} onClick={addNote}>
        + 便签
      </button>
      <select className="nodrag rounded-md border border-white/15 bg-neutral-800 px-2 py-1 text-xs text-neutral-100" value="" onChange={(e) => addScene(e.target.value)}>
        <option value="">+ 场景卡</option>
        {p.library.map((sc) => (
          <option key={sc.id} value={sc.id}>
            {sc.name}
          </option>
        ))}
      </select>
      <button type="button" className={btn} onClick={linkInOrder}>
        按镜头顺序连好
      </button>
      <button type="button" className="rounded-md bg-amber-400 px-2 py-1 text-xs font-semibold text-neutral-900 hover:bg-amber-300" onClick={ctx.play}>
        ▶ 按连线预览
      </button>
      <span className="text-center text-[11px] text-neutral-400">{saved ? "已自动保存" : "保存中…"}</span>
      <span className="text-[11px] text-neutral-400">可拖动卡片整理画布，滚动鼠标滚轮缩放。{!p.embedded ? "要安排播放顺序，从一镜的「结尾」拉线到下一镜的「开头」。" : null}</span>
    </>
  );
  return (
    <CanvasCtx.Provider value={ctx}>
      <div className={`${p.embedded ? "h-[78vh] min-h-[32rem] flex flex-col" : "h-[calc(100vh-5rem)] min-h-[32rem]"} w-full overflow-hidden rounded-xl border border-white/10`}>
        {p.embedded ? <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-neutral-900/95 px-3 py-2 text-sm">
          <span className="text-neutral-300">从左到右做，下一步就在卡片上。<span className="ml-2 text-xs text-neutral-500">{saved ? "画布已保存" : "正在保存…"}</span></span>
          <details className="text-neutral-300"><summary className="cursor-pointer">更多画布工具</summary><div className="mt-2 flex flex-wrap gap-2">{toolbar}</div></details>
        </div> : null}
        <div ref={box} className={p.embedded ? "min-h-0 flex-1" : "h-full w-full"}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          className="h-full w-full"
          onNodesChange={onNodesChange}
          onNodeDragStop={onDragStop}
          onConnect={onConnect}
          isValidConnection={valid}
          onEdgesChange={onEdgesChange}
          onEdgesDelete={onEdgesDelete}
          deleteKeyCode={["Backspace", "Delete"]}
          colorMode="dark"
          ariaLabelConfig={{
            "controls.ariaLabel": "画布缩放工具",
            "controls.zoomIn.ariaLabel": "放大画布",
            "controls.zoomOut.ariaLabel": "缩小画布",
            "controls.fitView.ariaLabel": "显示全部卡片",
            "controls.interactive.ariaLabel": "锁定或解锁画布",
            "minimap.ariaLabel": "画布缩略图",
            "handle.ariaLabel": "连线点",
            "node.a11yDescription.default": "按回车键或空格键选中卡片，按删除键移除，按 Esc 键取消。",
            "node.a11yDescription.keyboardDisabled": "按回车键或空格键选中卡片，再按方向键移动。按删除键移除，按 Esc 键取消。",
            "node.a11yDescription.ariaLiveMessage": ({ x, y }) => `已移动选中的卡片，新位置：横向 ${x}，纵向 ${y}。`,
            "edge.a11yDescription.default": "按回车键或空格键选中连线，按删除键移除，按 Esc 键取消。",
          }}
          minZoom={0.15}
          defaultViewport={p.embedded ? undefined : firstView}
          onInit={initializeViewport}
          autoPanSpeed={6}
          onMove={(_, vp) => (view.current = vp)}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.5} />
          <Controls showInteractive={false} />
          <MiniMap pannable zoomable nodeStrokeWidth={3} />
          {!p.embedded ? <Panel position="top-left" className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-neutral-900/95 p-2 text-sm">{toolbar}</Panel> : null}
          {msg ? (
            <Panel position="bottom-center" className="flex items-center gap-3 rounded-lg border border-amber-400/40 bg-neutral-900 px-3 py-2 text-sm text-amber-100">
              {msg}
              <button type="button" className={btn} onClick={() => setMsg("")}>
                知道了
              </button>
            </Panel>
          ) : null}
        </ReactFlow>
        </div>
      </div>
      {clips ? <Player clips={clips} onClose={() => setClips(null)} /> : null}
    </CanvasCtx.Provider>
  );
}
