"use client";

import { askConfirm } from "@/components/ConfirmHost";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { useEffect, useMemo, useRef, useState, useTransition, type PointerEvent as ReactPointerEvent } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { saveSetLayoutAction } from "@/app/production-actions";
import type { SetLayout, SetMove, SetProp } from "@/lib/production-repo";
import { frameShot, MOVES } from "@/lib/shorts-set";
import { autoFrameNovice, frameNoviceLayout, NOVICE_ACTIONS, NOVICE_MOVE_DESCRIPTIONS, noviceActionKeys, noviceActionOf, noviceCameraPreset } from "@/lib/novice-framing";
import { dragSceneObject, type HandleObject, type SceneHandle } from "@/lib/novice-handles";
import { noviceMotionIssues, noviceMotionPose, noviceStagePose, noviceWantsGrip } from "@/lib/novice-contact";
import { alignCameraStart, cameraDuration, cameraFrameCount, cameraFrameSize, cameraPose, cameraPreset, cameraStart, cleanCameraPath, MAX_CAMERA_BATCH, MAX_CAMERA_KEYS, MAX_CAMERA_UPLOAD, rebaseCameraPath, sampleCamera, type CameraPath, type CameraPose } from "@/lib/camera-path";
import type { SceneItem } from "@/lib/shorts-scenes";
import { gripCount, itemAt, itemLabel, roomBox, touchesSeat, wallBetween, wantsSeat } from "@/lib/stage-rules";
import { buildFigure, buildScene } from "@/components/shorts/scene-mesh";
import { estimateRig, figuresOf, KB002_RIG, rideOf, type FigureSpec, type ProductRig, type RideKind } from "@/lib/figures";
import { OP_POSES, parseOp } from "@/lib/shorts-operator";
import { short3dSave } from "@/lib/short-3d-save";
import { MAX_MOTION_KEYS, productProxySize, sampleMotion, type MotionKey, type MotionPose } from "@/lib/scene-motion";
import { fitProductFraming, framingError, projectProduct, toThree as toV, verticalFov } from "@/lib/product-framing";
import { FirstFrameFraming } from "./FirstFrameFraming";

const SCENE_HANDLES: { id: SceneHandle; label: string; icon: string }[] = [
  { id: "move", label: "平移", icon: "✥" },
  { id: "turn", label: "转向", icon: "↻" },
  { id: "height", label: "升降", icon: "↕" },
  { id: "distance", label: "距离", icon: "↔" },
  { id: "zoom", label: "变焦", icon: "±" },
  { id: "aim", label: "看向", icon: "◎" },
];

export interface SetShot {
  code: string;
  /** 按钮上显示的名字；没有就用 code */
  label?: string;
  title: string;
  original: SetLayout;
  edited: SetLayout | null;
  noviceAuto?: SetLayout;
  refs: { label: string; fileId: string; video: boolean; url?: string }[];
  /** 有值时本镜只能看不能保存，值是原因 */
  locked?: string;
  accepted?: boolean;
  /** 机位已存但还没有 3D 构图：保存按钮要可点 */
  needsCapture?: boolean;
  seconds?: number;
  selfie?: boolean;
  firstFrameUrl?: string;
  cameraExport?: { url: string; revision: string; ready: boolean };
}

const cameraPathFor = (layout: SetLayout, mounted?: boolean) =>
  mounted ? cameraPreset(layout, { kind: "static", amount: 0 }) : layout.cameraPath ?? cameraPreset(layout);

/** 镜头朝向：北 = 0°，东 = 90° */
const heading = (l: SetLayout) => ((Math.atan2(l.lookAt[0] - l.camPos[0], l.lookAt[1] - l.camPos[1]) * 180) / Math.PI + 360) % 360;
const angleDiff = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};
const MARKER_LAYER = 1;

// 必须定义在组件外：定义在里面时每次重绘都是新组件，滑块会被重建，拖动中途断掉
function Slider({ label, value, min, max, step, onChange, unit }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; unit: string }) {
  return (
    <label className="block text-xs text-neutral-400">
      <span className="flex justify-between">
        <span>{label}</span>
        <span className="text-white">
          {value.toFixed(step < 1 ? 2 : 0)} {unit}
        </span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-amber-400" />
    </label>
  );
}
type Handle = "cam" | "target" | "bike";

export function Set3D({
  projectId,
  episode,
  shots,
  mapProps,
  sceneItems,
  glbUrl,
  productSize,
  productLengthCm,
  initialCode,
  codePrefix = "E2-",
  onSave,
  onCapture,
  onCaptureProduct,
  onCaptureFinished,
  placeholderProduct,
  onShotChange,
  rig,
  productLen,
  productWidth,
  productHeight,
  moveExtra,
  operators,
  autoCapture,
  captureOnly = false,
  live,
  captureSignal = 0,
  onDirty,
  onLayoutChange,
  onCam,
  otherDirty = false,
  camSet,
  compact = false,
  activeCode,
  controlsSlot,
  novice = false,
  noviceKeepGround = true,
  rideKind,
}: {
  novice?: boolean;
  noviceKeepGround?: boolean;
  rideKind?: RideKind;
  /** 三栏 3D 页：机位设置渲染到右边属性栏 */
  controlsSlot?: HTMLElement | null;
  projectId: string;
  episode: number;
  shots: SetShot[];
  mapProps: SetProp[];
  /** 短视频场地库：按镜头给出有形状的家具（优先于 mapProps 方块） */
  sceneItems?: Record<string, SceneItem[]>;
  glbUrl: string | null;
  productSize?: string;
  productLengthCm?: number | null;
  initialCode: string;
  codePrefix?: string;
  /** 传了就用它保存（短视频），并显示运镜编辑 */
  onSave?: (code: string, layout: SetLayout | null) => Promise<{ error?: string }>;
  /** 传了就在保存机位后同时截下 3D 构图，参数是摄影机画面 PNG */
  onCapture?: (code: string, png: string) => Promise<{ error?: string }>;
  /** 只拍产品、白底、从本镜机位方向看的同角度参考图（代替 Blender 渲染） */
  onCaptureProduct?: (code: string, png: string) => Promise<{ error?: string }>;
  onCaptureFinished?: (code: string, error?: string) => void;
  /** 照片模型形状不准：截 3D 构图时把车换成同尺寸的灰块，免得 AI 照着灰模画错零件 */
  placeholderProduct?: boolean;
  onShotChange?: (code: string) => void;
  /** 产品接触点（按产品模型保存）；没有时按模型尺寸估算 */
  rig?: ProductRig | null;
  productLen?: number;
  productWidth?: number;
  productHeight?: number;
  /** 运镜框里额外的控件（短视频：拍摄者入镜） */
  moveExtra?: (code: string, locked: boolean, api: { layout: SetLayout; setCamH: (h: number) => void }) => React.ReactNode;
  /** 每镜拍摄者设置（短视频）：在镜头位置按姿态画出拍摄者人偶 */
  operators?: Record<string, string>;
  /** 进来就自动保存机位 + 3D 构图（摆放界面保存后跳过来） */
  autoCapture?: boolean;
  captureOnly?: boolean;
  /** 同页摆放编辑器里的人偶 / 产品位置：实时合进本镜机位画面（短视频） */
  live?: { figures: FigureSpec[]; bike?: [number, number]; bikeYaw: number; bikeLift?: number; bikePitch?: number; bikeRoll?: number; bikeGround?: number } | null;
  /** 数字变化 = 摆放刚保存过，自动保存机位 + 3D 构图 */
  captureSignal?: number;
  /** 机位有没有没保存的改动（同页离开提醒用） */
  onDirty?: (dirty: boolean) => void;
  onLayoutChange?: (layout: SetLayout) => void;
  /** 机位还没保存时也告诉外面（3D 视窗里的相机框、摆法检查跟着变） */
  onCam?: (c: Pick<SetLayout, "camPos" | "lookAt" | "lens">) => void;
  /** 同页别的编辑器有没保存的改动：切镜头时一起提醒 */
  otherDirty?: boolean;
  /** 外部（大脑）挪的机位：n 变一次套用一次，算没保存的改动 */
  camSet?: (Pick<SetLayout, "camPos" | "lookAt" | "lens"> & { n: number }) | null;
  /** 合并 3D 页用：镜头切换、保存都放在页面顶部，次要设置收起 */
  compact?: boolean;
  /** 外面切了镜头（已经问过要不要丢改动） */
  activeCode?: string;
}) {
  const router = useRouter();
  const [code, setCode] = useState(shots.some((s) => s.code === initialCode) ? initialCode : shots[0]?.code ?? "");
  const shot = shots.find((s) => s.code === code) ?? shots[0];
  const [layout, setLayout] = useState<SetLayout>(shot.edited ?? shot.original);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const camCanvas = useRef<HTMLCanvasElement>(null);
  const productShotRef = useRef<(() => string | null) | null>(null);
  const productPointsRef = useRef<((layout: SetLayout) => THREE.Vector3[]) | null>(null);
  const proxyRef = useRef<((on: boolean) => void) | null>(null);
  const [modelReady, setModelReady] = useState(!glbUrl);
  const [modelError, setModelError] = useState("");
  const [drawError, setDrawError] = useState("");
  const mapCanvas = useRef<HTMLCanvasElement>(null);
  const layoutRef = useRef(layout);
  const [rigSaved] = useState<ProductRig | null>(rig ?? null);
  const [autoRig, setAutoRig] = useState<ProductRig | null>(null);
  const rigUse = rigSaved ?? autoRig ?? KB002_RIG;
  const rigRef = useRef(rigUse);
  useEffect(() => {
    rigRef.current = rigUse;
  }, [rigUse]);
  const viewRef = useRef({ cx: 0, cz: 0, span: 30 });
  const propsRef = useRef<THREE.Group | null>(null);
  const [timelineTime, setTimelineTime] = useState(0);
  const frameTimeRef = useRef(0);
  frameTimeRef.current = timelineTime;
  const [motionTarget, setMotionTarget] = useState("product");
  const [selectedObject, setSelectedObject] = useState<HandleObject | null>(null);
  const selection = useRef<HandleObject | null>(null);
  const handleBox = useRef<HTMLDivElement>(null);
  const handleAnchor = useRef<HTMLSpanElement>(null);
  const screenToFloor = useRef<((e: { clientX: number; clientY: number }) => THREE.Vector3 | null) | null>(null);
  const handleDrag = useRef<{ pointer: number; object: HandleObject; action: SceneHandle; layout: SetLayout; x: number; y: number; scale: number; ground: THREE.Vector3 } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [playbackId, setPlaybackId] = useState(0);
  const [exportState, setExportState] = useState<{ code: string; status: string; busy?: boolean; ready?: boolean } | null>(null);
  const previewRef = useRef<number | null>(null);
  const drawRef = useRef<((pose?: CameraPose) => void) | null>(null);
  const renderFramesRef = useRef<((path: CameraPath, onFrame: (frame: Blob, index: number, count: number) => Promise<void>) => Promise<void>) | null>(null);
  const timelineShot = useRef(shot);
  timelineShot.current = shot;
  const trial = Boolean(shot.locked && shot.cameraExport && !shot.needsCapture && onSave && !captureOnly);
  const trialRef = useRef(trial);
  trialRef.current = trial;
  const seconds = cameraDuration(shot.seconds ?? 3);
  const path = cameraPathFor(layout, shot.selfie);
  const motionTargets = [
    ...(layout.bike ? [{ id: "product", label: "产品" }] : []),
    ...figuresOf(layout).filter((f) => !f.onProduct || !layout.bike).map((f, i) => ({ id: `figure:${f.id}`, label: `${f.kind === "adult" ? "大人" : "小孩"} · ${i + 1}` })),
  ];
  const target = motionTargets.some((t) => t.id === motionTarget) ? motionTarget : motionTargets[0]?.id;
  const motionKeys = layout.sceneMotion?.find((t) => t.target === target)?.keys ?? [];
  const motionTime = Math.round(timelineTime * 1000) / 1000;
  const motionPose = sampleMotion(motionKeys, motionTime);
  const canRecordMotion = motionKeys.length < MAX_MOTION_KEYS || motionKeys.some((k) => k.time === motionTime);
  const shotProps = useMemo(() => (shot.original.props?.length ? shot.original.props : mapProps), [shot, mapProps]);
  const shotItems = sceneItems?.[shot.code] ?? null;

  const dragHandleStart = (e: ReactPointerEvent<HTMLButtonElement>, action: SceneHandle) => {
    if (e.button !== 0 || shot.locked || pending || !selectedObject) return;
    const ground = screenToFloor.current?.(e);
    if (!ground) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    handleDrag.current = { pointer: e.pointerId, object: selectedObject, action, layout: layoutRef.current,
      x: e.clientX, y: e.clientY, scale: viewRef.current.span / Math.max(1, mapCanvas.current?.clientHeight ?? 1), ground };
  };
  const dragHandleMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = handleDrag.current;
    if (!d || d.pointer !== e.pointerId || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const point = screenToFloor.current?.(e);
    if (!point || Math.hypot(e.clientX - d.x, e.clientY - d.y) < 2) return;
    const next = dragSceneObject(d.layout, d.object, d.action, {
      x: point.x - d.ground.x, y: d.ground.z - point.z, across: (e.clientX - d.x) * d.scale, up: (d.y - e.clientY) * d.scale,
    });
    previewRef.current = null;
    setTimelineTime(0);
    setPlaying(false);
    setLayout(next);
    setDirty(true);
  };
  const dragHandleEnd = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (handleDrag.current?.pointer === e.pointerId) handleDrag.current = null;
  };

  useEffect(() => {
    layoutRef.current = layout;
  }, [layout]);
  const opRef = useRef<string | null>(null);
  useEffect(() => {
    opRef.current = operators ? (operators[code] ?? "") : null;
  }, [operators, code]);

  /** 地图自动缩放：机位、看向点和房间（地板 / 墙）都框进来 */
  const recenter = (l: SetLayout, items: SceneItem[] | null = shotItems, overview = false) => {
    const c = toV(l.camPos);
    const t = toV(l.lookAt);
    if (novice && !overview) {
      const [x, y] = l.bike ?? [0, 0];
      const subjects = [...(l.bike ? [new THREE.Vector3(x, 0, -y)] : []),
        ...figuresOf(l).map((f) => new THREE.Vector3(x + (f.onProduct ? 0 : f.dx), 0, -y - (f.onProduct ? 0 : f.dy)))];
      const bounds = new THREE.Box3().setFromPoints([c, t, ...subjects]);
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      viewRef.current = { cx: center.x, cz: center.z, span: Math.max(2.4, Math.hypot(size.x, size.z) * 0.83 + size.y * 0.42) };
      return;
    }
    const room = items?.length ? roomBox(items) : null;
    if (room) {
      const x0 = Math.min(room.x0, c.x, t.x);
      const x1 = Math.max(room.x1, c.x, t.x);
      const z0 = Math.min(-room.y1, c.z, t.z);
      const z1 = Math.max(-room.y0, c.z, t.z);
      viewRef.current = { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, span: Math.min(60, Math.max(6, (z1 - z0) * 1.2, ((x1 - x0) * 1.2) / 2.33)) };
      return;
    }
    const dist = Math.min(c.distanceTo(t), 40);
    viewRef.current = { cx: (c.x + t.x) / 2, cz: (c.z + t.z) / 2, span: Math.max(novice ? 8 : 12, dist * 2.2) };
  };

  const outside = shotItems?.length ? wallBetween([layout.camPos[0], layout.camPos[1]], layout.camPos[2], shotItems) : null;
  const camIn = shotItems ? itemAt([layout.camPos[0], layout.camPos[1]], layout.camPos[2], shotItems) : undefined;
  const camOut = outside ? `机位在「${itemLabel(outside.wall, shotItems ?? [])}」外面：拍出来会被墙挡住` : camIn ? `机位在「${itemLabel(camIn, shotItems ?? [])}」里面：拍出来会被挡住，挪开一点` : "";

  const pick = async (s: SetShot, force = false) => {
    if (!force && (dirty || otherDirty) && s.code !== code && !await askConfirm("这个镜头的修改还没保存，切换会丢掉。确定切换？")) return;
    setCode(s.code);
    onShotChange?.(s.code);
    const l = s.edited ?? s.original;
    previewRef.current = null;
    setPlaying(false);
    setTimelineTime(0);
    setLayout(l);
    setDirty(false);
    setMsg("");
    recenter(l, sceneItems?.[s.code] ?? null);
    const url = new URL(window.location.href);
    url.searchParams.set("shot", s.code);
    router.replace(url.pathname + url.search, { scroll: false });
  };

  const update = (patch: Partial<SetLayout>) => {
    previewRef.current = null;
    setPlaying(false);
    setLayout((l) => {
      const next = { ...l, ...(trial ? { cameraPath: path } : {}), ...patch };
      return shot.selfie ? cameraStart(next, true) : next;
    });
    if (!trial) setDirty(true);
  };

  const scrub = (time: number) => {
    setPlaying(false);
    setTimelineTime(time);
    previewRef.current = time;
  };
  const changeMotion = (keys: MotionKey[], time: number) => {
    if (!target) return;
    const other = (layout.sceneMotion ?? []).filter((t) => t.target !== target);
    const sceneMotion = keys.length ? [...other, { target, keys: [...keys].sort((a, b) => a.time - b.time) }] : other;
    setLayout((l) => ({ ...l, sceneMotion }));
    if (!trial) setDirty(true);
    scrub(time);
  };
  const recordMotion = (patch: Partial<MotionPose> = {}) => {
    if (!canRecordMotion) return;
    const keys = motionKeys.length || motionTime === 0 ? motionKeys : [{ time: 0, x: 0, y: 0, z: 0, yaw: 0 }];
    changeMotion([...keys.filter((k) => k.time !== motionTime), { ...motionPose, ...patch, time: motionTime }], motionTime);
  };
  const editAt = (time: number) => {
    scrub(time);
    previewRef.current = null;
    const pose = cameraPose(sampleCamera(layout, path, time, seconds, code, false, false));
    setLayout((l) => ({ ...l, ...pose, cameraPath: path }));
  };
  const changeKeys = (keys: typeof path.keys) => {
    update({ cameraPath: { ...path, keys: [...keys].sort((a, b) => a.time - b.time) } });
  };
  const recordKey = () => {
    const time = Math.round(timelineTime * 1000) / 1000;
    const matching = path.keys.some((k) => k.time === time);
    if (!matching && path.keys.length >= MAX_CAMERA_KEYS) return;
    const pose = previewRef.current === null ? cameraPose(layout) : cameraPose(sampleCamera(layout, path, time, seconds, code, false, false));
    update({ ...pose, cameraPath: { ...path, keys: [...path.keys.filter((k) => k.time !== time), { ...pose, time }].sort((a, b) => a.time - b.time) } });
  };
  useEffect(() => {
    if (!playing) return;
    const begin = performance.now();
    const from = previewRef.current ?? 0;
    let raf = 0;
    const tick = (now: number) => {
      const time = Math.min(1, from + (now - begin) / (1000 * seconds));
      previewRef.current = time;
      setTimelineTime(time);
      if (time < 1) raf = requestAnimationFrame(tick);
      else setPlaying(false);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, seconds, playbackId]);

  const recenterRef = useRef(recenter);
  recenterRef.current = recenter;
  useEffect(() => {
    recenterRef.current(layoutRef.current);
    const camEl = camCanvas.current;
    const mapEl = mapCanvas.current;
    if (!camEl || !mapEl) return;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#c9d3dc");
    scene.add(new THREE.HemisphereLight("#eef3ff", "#4a5235", 1.6));
    const sun = new THREE.DirectionalLight("#fff1dc", 1.6);
    sun.position.set(-30, 40, 20);
    scene.add(sun);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.MeshLambertMaterial({ color: novice ? "#e2e8f0" : "#5d6b44" }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.04;
    scene.add(ground);
    const propsGroup = new THREE.Group();
    scene.add(propsGroup);
    propsRef.current = propsGroup;

    const bike = new THREE.Group();
    scene.add(bike);
    const dimensions = novice && productLen && productHeight && productWidth
      ? [productLen, productHeight, productWidth] as const : productProxySize(productSize, productLengthCm);
    const [length, height, width] = dimensions;
    const material = new THREE.MeshLambertMaterial({ color: novice ? "#466783" : "#f4f4f2" });
    const bikeStandIn = new THREE.Group();
    const part = (geometry: THREE.BufferGeometry, x: number, y: number, z: number, surface = material) => {
      const mesh = new THREE.Mesh(geometry, surface);
      mesh.position.set(x, y, z);
      bikeStandIn.add(mesh);
      return mesh;
    };
    if (novice && (rideKind === "balance" || rideKind === "tricycle")) {
      const rubber = new THREE.MeshLambertMaterial({ color: "#28323c" });
      const radius = Math.min(length * 0.19, height * 0.27);
      const edge = length / 2 - radius, middle = height * 0.53;
      const wheel = (x: number, z: number) => {
        part(new THREE.CylinderGeometry(radius, radius, width * 0.14, 24), x, radius, z, rubber).rotation.x = Math.PI / 2;
      };
      wheel(edge, 0);
      if (rideKind === "tricycle") {
        wheel(-edge, width * 0.43);
        wheel(-edge, -width * 0.43);
      } else wheel(-edge, 0);
      const tube = (ax: number, ay: number, bx: number, by: number) => {
        const thickness = Math.min(width, height) * 0.065;
        const mesh = part(new THREE.CylinderGeometry(thickness, thickness, Math.hypot(bx - ax, by - ay), 12),
          (ax + bx) / 2, (ay + by) / 2, 0);
        mesh.rotation.z = Math.atan2(ax - bx, by - ay);
      };
      const grip = rigRef.current;
      tube(edge, radius, -grip.gripFwd, middle);
      tube(-edge, radius, -grip.gripFwd, grip.gripY);
      tube(grip.seatBack, middle * 0.66, grip.seatBack, grip.seatY);
      part(new THREE.BoxGeometry(length * 0.2, height * 0.06, width * 0.55), grip.seatBack, grip.seatY, 0, rubber);
      part(new THREE.BoxGeometry(length * 0.08, height * 0.07, grip.gripX * 2 + width * 0.08), -grip.gripFwd, grip.gripY, 0, rubber);
    } else {
      const proxy = novice ? new THREE.CylinderGeometry(0.5, 0.5, 1, 32).scale(...dimensions) : new THREE.BoxGeometry(...dimensions);
      part(proxy, 0, height / 2, 0);
    }
    bike.add(bikeStandIn);
    let disposed = false;
    if (glbUrl) {
      new GLTFLoader().load(glbUrl, (g) => {
        if (disposed) return;
        const obj = g.scene;
        const box = new THREE.Box3().setFromObject(obj);
        const c = box.getCenter(new THREE.Vector3());
        obj.position.set(-c.x, -box.min.y, -c.z);
        bike.remove(bikeStandIn);
        bike.add(obj);
        const s = box.getSize(new THREE.Vector3());
        const proxy = new THREE.Mesh(new THREE.BoxGeometry(s.x, s.y, s.z), new THREE.MeshLambertMaterial({ color: "#d8d8d8", transparent: true, opacity: 0.4, depthWrite: false }));
        proxy.position.y = s.y / 2;
        proxyRef.current = (on) => {
          obj.visible = !on;
          if (on) bike.add(proxy);
          else bike.remove(proxy);
        };
        // KB002 等模型车头沿 x 轴：长 = x，宽 = z
        setAutoRig(estimateRig(s.x, s.z, s.y));
        setModelReady(true);
      }, undefined, () => {
        if (!disposed) setModelError("产品 3D 模型没加载出来，请刷新页面再试");
      });
    }
    const figGroup = new THREE.Group();
    scene.add(figGroup);
    let figKey = "";
    const placeProduct = (l: SetLayout, time: number) => {
      if (!l.bike) return;
      const m = sampleMotion(l.sceneMotion?.find((track) => track.target === "product")?.keys, time);
      bike.position.set(l.bike[0] + m.x, (l.bikeLift ?? 0) + m.z, -(l.bike[1] + m.y));
      bike.rotation.set(((l.bikeRoll ?? 0) * Math.PI) / 180, (((l.bikeYaw ?? 0) + m.yaw - 90) * Math.PI) / 180, (-(l.bikePitch ?? 0) * Math.PI) / 180, "YXZ");
    };
    productPointsRef.current = (l) => {
      if (!l.bike) return [];
      placeProduct(l, 0);
      bike.updateWorldMatrix(true, true);
      const points: THREE.Vector3[] = [];
      for (const root of bike.children) root.traverseVisible((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        const position = object.geometry.getAttribute("position");
        for (let i = 0; i < (position?.count ?? 0); i++) {
          points.push(object.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(object.matrixWorld));
        }
      });
      return points;
    };

    const marker = (color: string, r: number) => {
      const m = new THREE.Mesh(new THREE.CircleGeometry(r, 24), new THREE.MeshBasicMaterial({ color, depthTest: false }));
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 10;
      m.layers.set(MARKER_LAYER);
      scene.add(m);
      return m;
    };
    const camMark = novice ? new THREE.Group() : marker("#fbbf24", 1);
    if (novice) {
      const amber = new THREE.MeshBasicMaterial({ color: "#d97706", depthTest: false });
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.36, 0.8, 16), amber);
      lens.rotation.x = Math.PI / 2;
      lens.position.z = 0.85;
      camMark.add(new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.08, 1.1), amber), lens);
      camMark.traverse((o) => { o.layers.set(MARKER_LAYER); o.renderOrder = 11; });
      scene.add(camMark);
      const grid = new THREE.GridHelper(80, 160, "#a4b4c7", "#c4cfdd");
      grid.position.y = 0.003;
      grid.layers.set(MARKER_LAYER);
      scene.add(grid);
    }
    const targetMark = novice ? null : marker("#38bdf8", 0.7);
    const bikeMark = novice ? null : marker("#f43f5e", 0.7);
    const fovGeo = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    const fovLine = new THREE.Line(fovGeo, new THREE.LineBasicMaterial({ color: "#fbbf24", depthTest: false }));
    fovLine.renderOrder = 11;
    fovLine.layers.set(MARKER_LAYER);
    scene.add(fovLine);

    const shotCam = new THREE.PerspectiveCamera(40, 2.33, 0.03, 2000);
    scene.add(shotCam);
    const mapCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000);
    mapCam.layers.enable(MARKER_LAYER);
    if (!novice) mapCam.up.set(0, 0, -1);
    let azimuth = Math.PI / 4;
    let camR: THREE.WebGLRenderer | null = null;
    let mapR: THREE.WebGLRenderer | null = null;
    try {
      camR = new THREE.WebGLRenderer({ canvas: camEl, antialias: true, preserveDrawingBuffer: true });
      if (!captureOnly) mapR = new THREE.WebGLRenderer({ canvas: mapEl, antialias: true });
    } catch {
      camR?.dispose();
      // 浏览器这会儿开不出 3D（名额用完或显卡出错）：别整页崩掉，说清楚；一键摆好记下这镜接着做下一镜
      const why = "浏览器这会儿打不开 3D 画面，刷新页面再试";
      disposed = true;
      queueMicrotask(() => setDrawError(why));
      return;
    }
    for (const r of [camR, mapR]) r?.setPixelRatio(captureOnly ? 1 : Math.min(window.devicePixelRatio, 2));
    // 一键摆好会连着换好几镜：离开页面时马上还掉 WebGL，不然浏览器的 3D 名额用完，后面的镜头画不出来
    const freeGl = () => [camR, mapR].forEach((r) => (r?.dispose(), r?.forceContextLoss()));
    window.addEventListener("pagehide", freeGl);

    const fit = (r: THREE.WebGLRenderer, el: HTMLCanvasElement) => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      const s = r.getSize(new THREE.Vector2());
      if (w && h && (s.x !== w || s.y !== h)) r.setSize(w, h, false);
      return w / Math.max(h, 1);
    };

    // 同角度产品参考图：只留产品、白底，沿「产品 → 本镜摄影机」的方向把产品拍满画面
    // 用页面已有的渲染器画到离屏缓冲里：不再新建 WebGL（视频页小窗里新建常常失败，角度图就悄悄没存上）
    productShotRef.current = () => {
      if (!bike.visible || bikeStandIn.parent) return null;
      const W = 768;
      const rt = new THREE.WebGLRenderTarget(W, W);
      rt.texture.colorSpace = THREE.SRGBColorSpace;
      const hide = [ground, propsGroup, figGroup];
      const was = hide.map((o) => o.visible);
      const bg = scene.background;
      const prev = camR.getRenderTarget();
      try {
        for (const o of hide) o.visible = false;
        scene.background = new THREE.Color("#ffffff");
        const box = new THREE.Box3().setFromObject(bike);
        const c = box.getCenter(new THREE.Vector3());
        const rad = box.getSize(new THREE.Vector3()).length() / 2 || 1;
        const cam = new THREE.PerspectiveCamera(30, 1, rad / 100, rad * 100);
        const d = shotCam.position.clone().sub(c);
        if (d.lengthSq() < 1e-6) d.set(0, 0, 1);
        cam.position.copy(c).add(d.normalize().multiplyScalar((rad / Math.sin(Math.PI / 12)) * 1.05));
        cam.lookAt(c);
        camR.setRenderTarget(rt);
        camR.render(scene, cam);
        const buf = new Uint8Array(W * W * 4);
        camR.readRenderTargetPixels(rt, 0, 0, W, W, buf);
        const cv = document.createElement("canvas");
        cv.width = W;
        cv.height = W;
        const ctx = cv.getContext("2d");
        if (!ctx) return null;
        const img = ctx.createImageData(W, W);
        // WebGL 读出来是倒的：逐行翻过来
        for (let y = 0; y < W; y++) img.data.set(buf.subarray((W - 1 - y) * W * 4, (W - y) * W * 4), y * W * 4);
        ctx.putImageData(img, 0, 0);
        return cv.toDataURL("image/png");
      } catch {
        return null;
      } finally {
        camR.setRenderTarget(prev);
        scene.background = bg;
        hide.forEach((o, i) => (o.visible = was[i]));
        rt.dispose();
      }
    };

    let raf = 0;
    const draw = (pose?: CameraPose & { roll?: number }, output?: THREE.WebGLRenderTarget, frameTime?: number) => {
      const base = layoutRef.current;
      const shot = timelineShot.current;
      const t = previewRef.current;
      const motionTime = frameTime ?? t ?? 0;
      const subject = (id: string) => sampleMotion(base.sceneMotion?.find((track) => track.target === id)?.keys, motionTime);
      const sampled = !pose && t !== null ? sampleCamera(base, cameraPathFor(base, shot.selfie), t, cameraDuration(shot.seconds ?? 3), shot.code, false) : null;
      const camera = pose ?? sampled ?? cameraPose(base);
      const l = { ...base, ...camera };
      const v = viewRef.current;
      const cam = toV(l.camPos);
      const target = toV(l.lookAt);
      const hf = 2 * Math.atan(18 / l.lens);
      if (!output) fit(camR, camEl);
      shotCam.aspect = l.aspect;
      shotCam.fov = verticalFov(l.lens, l.aspect);
      shotCam.position.copy(cam);
      shotCam.lookAt(target);
      shotCam.rotateZ(pose?.roll ?? sampled?.roll ?? 0);
      shotCam.updateProjectionMatrix();

      const hasBike = Boolean(l.bike);
      bike.visible = hasBike;
      if (bikeMark) bikeMark.visible = hasBike;
      if (l.bike) {
        placeProduct(l, motionTime);
        bikeMark?.position.set(bike.position.x, 0.02, bike.position.z);
      }
      const figs = figuresOf(l);
      const rg = rigRef.current;
      const novicePose = novice ? noviceMotionPose(l, rg, motionTime) : null;
      const key = JSON.stringify([figs, rg, hasBike]);
      if (key !== figKey) {
        figKey = key;
        for (const c of [...figGroup.children]) {
          figGroup.remove(c);
          c.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        }
        // 人偶本地 +z 朝前；骑乘时挂在和产品一样的变换下（车侧倾 / 抬头 / 离地，人一起动），原点放在座椅中心
        for (const f of figs) {
          const ride = f.onProduct && Boolean(l.bike);
          const g = buildFigure(f.kind, ride ? "ride" : f.pose === "ride" ? "stand" : f.pose, { ride: rideOf(rg), custom: f.custom, h: f.h });
          const mount = new THREE.Group();
          if (ride) {
            g.rotation.y = -Math.PI / 2;
            g.position.set(rg.seatBack, 0, 0);
          }
          mount.add(g);
          figGroup.add(mount);
        }
      }
      figs.forEach((f, i) => {
        const mount = figGroup.children[i];
        if (f.onProduct && hasBike) {
          mount.position.copy(bike.position);
          mount.rotation.copy(bike.rotation);
        } else if (novicePose) {
          const at = novicePose.figures[i];
          mount.position.set((novicePose.bike?.[0] ?? 0) + at.dx, at.lift ?? 0, -((novicePose.bike?.[1] ?? 0) + at.dy));
          mount.rotation.y = Math.PI - at.yaw * Math.PI / 180;
        } else {
          const m = subject(`figure:${f.id}`);
          mount.position.set((l.bike?.[0] ?? 0) + f.dx + m.x, (f.lift ?? 0) + m.z, -((l.bike?.[1] ?? 0) + f.dy + m.y));
          mount.rotation.y = Math.PI - ((f.yaw + m.yaw) * Math.PI) / 180;
        }
      });

      camMark.position.set(cam.x, novice ? cam.y : 0.03, cam.z);
      if (novice) camMark.lookAt(target);
      targetMark?.position.set(target.x, 0.03, target.z);
      const dir = new THREE.Vector3(target.x - cam.x, 0, target.z - cam.z).normalize();
      const len = novice ? Math.min(v.span * 0.65, cam.distanceTo(target)) : v.span * 0.6;
      const a = dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), hf / 2).multiplyScalar(len).add(cam);
      const b = dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -hf / 2).multiplyScalar(len).add(cam);
      const pos = fovGeo.getAttribute("position") as THREE.BufferAttribute;
      pos.setXYZ(0, a.x, 0.05, a.z);
      pos.setXYZ(1, cam.x, novice ? cam.y : 0.05, cam.z);
      pos.setXYZ(2, b.x, 0.05, b.z);
      pos.setXYZ(3, a.x, 0.05, a.z);
      pos.needsUpdate = true;
      const s = v.span / 30;
      camMark.scale.setScalar(novice ? v.span / 23 : s);
      targetMark?.scale.setScalar(s);
      bikeMark?.scale.setScalar(s);

      if (output) {
        const previous = camR.getRenderTarget();
        try {
          camR.setRenderTarget(output);
          camR.render(scene, shotCam);
        } finally {
          camR.setRenderTarget(previous);
        }
        return;
      }
      camR.render(scene, shotCam);
      if (!mapR || !mapEl.clientWidth) return;
      const mapAspect = fit(mapR, mapEl);
      mapCam.left = (-v.span / 2) * mapAspect;
      mapCam.right = (v.span / 2) * mapAspect;
      mapCam.top = v.span / 2;
      mapCam.bottom = -v.span / 2;
      const centerY = novice ? 0.45 : 0;
      mapCam.position.set(v.cx + (novice ? 300 * Math.sin(azimuth) : 0), 300 + centerY, v.cz + (novice ? 300 * Math.cos(azimuth) : 0));
      mapCam.lookAt(v.cx, centerY, v.cz);
      mapCam.updateProjectionMatrix();
      mapCam.updateMatrixWorld();

      mapR.render(scene, mapCam);
      if (selection.current && handleBox.current && handleAnchor.current) {
        const w = mapEl.clientWidth, h = mapEl.clientHeight;
        const obj = selection.current;
        const mount = obj.startsWith("figure:") ? figGroup.children[figs.findIndex((f) => `figure:${f.id}` === obj)] : undefined;
        const at = obj === "camera" ? cam.clone() : obj === "product"
          ? bike.localToWorld(new THREE.Vector3(0, dimensions[1] / 2, 0))
          : mount?.children[0]?.localToWorld(new THREE.Vector3(0, 0.55, 0));
        const box = handleBox.current;
        const pin = handleAnchor.current;
        if (at) {
          at.project(mapCam);
          const x = (at.x + 1) * w / 2, y = (1 - at.y) * h / 2;
          const bw = box.offsetWidth, bh = box.offsetHeight;
          const px = x + bw + 18 < w ? x + 14 : x - bw - 14;
          box.style.transform = `translate(${Math.max(5, Math.min(w - bw - 5, px))}px,${Math.max(5, Math.min(h - bh - 5, y - bh / 2))}px)`;
          pin.style.transform = `translate(${Math.max(4, Math.min(w - 4, x))}px,${Math.max(4, Math.min(h - 4, y))}px)`;
        }
      }
    };
    const frame = () => {
      draw();
      raf = requestAnimationFrame(frame);
    };
    if (!captureOnly) raf = requestAnimationFrame(frame);
    drawRef.current = draw;
    renderFramesRef.current = async (path, onFrame) => {
      const l = layoutRef.current;
      const s = timelineShot.current;
      const sec = cameraDuration(s.seconds ?? 3);
      const count = cameraFrameCount(sec);
      const { width, height } = cameraFrameSize(l.aspect);
      const rt = new THREE.WebGLRenderTarget(width, height, { samples: 4 });
      rt.texture.colorSpace = THREE.SRGBColorSpace;
      const cv = document.createElement("canvas");
      cv.width = width;
      cv.height = height;
      const ctx = cv.getContext("2d");
      const rgba = new Uint8Array(width * height * 4);
      try {
        if (!ctx) throw new Error("浏览器未能绘制 3D 预览，请刷新后再试");
        const img = ctx.createImageData(width, height);
        for (let i = 0; i < count; i++) {
          if (disposed || l !== layoutRef.current || s.code !== timelineShot.current.code) throw new Error("镜头已更改，请重新导出");
          if (camR.getContext().isContextLost()) throw new Error("3D 画面已断开，请刷新后重新导出");
          const time = i / (count - 1);
          draw(sampleCamera(l, path, time, sec, s.code, false), rt, time);
          camR.readRenderTargetPixels(rt, 0, 0, width, height, rgba);
          for (let y = 0; y < height; y++) img.data.set(rgba.subarray((height - 1 - y) * width * 4, (height - y) * width * 4), y * width * 4);
          ctx.putImageData(img, 0, 0);
          const frame = await new Promise<Blob | null>((resolve) => cv.toBlob(resolve, "image/png"));
          if (!frame) throw new Error("浏览器未能绘制 3D 预览画面，请刷新后再试");
          await onFrame(frame, i, count);
        }
      } finally {
        rt.dispose();
      }
    };

    const ground3 = (e: { clientX: number; clientY: number }) => {
      const r = mapEl.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, mapCam);
      return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    };
    screenToFloor.current = ground3;
    let drag: { handle: Handle | "pan" | "select-camera" | `figure:${string}`; x: number; z: number; pointerX: number; layout: SetLayout } | null = null;
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const p = ground3(e);
      if (!p) return;
      const l = layoutRef.current;
      const near = viewRef.current.span * 0.05;
      const cands: [Handle | `figure:${string}`, number][] = timelineShot.current.locked && !trialRef.current ? [] : [
        ...(!novice ? ([
          ["cam", Math.hypot(p.x - l.camPos[0], -p.z - l.camPos[1])],
          ["target", Math.hypot(p.x - l.lookAt[0], -p.z - l.lookAt[1])],
        ] as [Handle, number][]) : []),
        ...(l.bike && !timelineShot.current.locked ? ([["bike", Math.hypot(p.x - l.bike[0], -p.z - l.bike[1])]] as [Handle, number][]) : []),
      ];
      if (novice && !timelineShot.current.locked) {
        for (const figure of figuresOf(l)) {
          if (!figure.onProduct || !l.bike) cands.push([`figure:${figure.id}`, Math.hypot(p.x - (l.bike?.[0] ?? 0) - figure.dx, -p.z - (l.bike?.[1] ?? 0) - figure.dy)]);
        }
      }
      const rect = mapEl.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2((e.clientX - rect.left) * 2 / rect.width - 1, 1 - (e.clientY - rect.top) * 2 / rect.height), mapCam);
      if (novice) ray.layers.enable(MARKER_LAYER);
      const figures = figuresOf(l);
      const hit = novice && !timelineShot.current.locked
        ? ray.intersectObjects([...(l.bike ? [bike] : []), figGroup, ...(!timelineShot.current.selfie ? [camMark] : [])], true)[0]?.object
        : undefined;
      let root = hit;
      while (root?.parent && root.parent !== figGroup && root !== bike && root !== camMark) root = root.parent;
      const figure = root?.parent === figGroup ? figures[figGroup.children.indexOf(root)] : undefined;
      const modelHandle = figure ? `figure:${figure.id}` as const : root === bike ? "bike" : root === camMark ? "select-camera" : undefined;
      const best = cands.sort((a, b) => a[1] - b[1])[0];
      const handle = modelHandle ?? (best && best[1] < near ? best[0] : "pan");
      if (novice) {
        const object = handle === "bike" ? "product" : handle === "select-camera" ? "camera" : handle.startsWith("figure:") ? handle as HandleObject : null;
        selection.current = object;
        setSelectedObject(object);
        if (object && object !== "camera") setMotionTarget(object);
      }
      drag = { handle, x: p.x, z: p.z, pointerX: e.clientX, layout: l };
      mapEl.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      const p = ground3(e);
      if (!p) return;
      const bx = Math.round(p.x * 100) / 100;
      const by = Math.round(-p.z * 100) / 100;
      if (drag.handle === "select-camera") return;
      if (drag.handle === "pan") {
        if (novice) {
          azimuth += (e.clientX - drag.pointerX) * 0.009;
          drag.pointerX = e.clientX;
          return;
        }
        viewRef.current.cx -= p.x - drag.x;
        viewRef.current.cz -= p.z - drag.z;
        return;
      }
      const h = drag.handle;
      const trial = trialRef.current;
      const active = timelineShot.current;
      if (active.locked && (!trial || h === "bike")) return;
      if (novice && (h === "bike" || h.startsWith("figure:"))) {
        const dx = p.x - drag.x, dy = drag.z - p.z;
        if (Math.hypot(dx, dy) < 0.005) return;
        previewRef.current = null;
        setTimelineTime(0);
        setPlaying(false);
        setLayout(dragSceneObject(drag.layout, h === "bike" ? "product" : h as HandleObject, "move", { x: dx, y: dy, across: 0, up: 0 }));
        setDirty(true);
        return;
      }
      previewRef.current = null;
      setPlaying(false);
      setLayout((l) => {
        if (h === "bike") return { ...l, bike: [bx, by] };
        if (h.startsWith("figure:")) return { ...l, figures: figuresOf(l).map((f) => h === `figure:${f.id}` ? { ...f, dx: bx - (l.bike?.[0] ?? 0), dy: by - (l.bike?.[1] ?? 0) } : f) };
        const pose = cameraPose(l);
        if (h === "cam") pose.camPos = [bx, by, l.camPos[2]];
        else pose.lookAt = [bx, by, l.lookAt[2]];
        const next = { ...l, ...(trial && !l.cameraPath ? { cameraPath: cameraPathFor(l, active.selfie) } : {}), ...pose };
        return active.selfie ? cameraStart(next, true) : next;
      });
      if (!trial) setDirty(true);
    };
    const up = () => {
      drag = null;
    };
    // 滚轮默认滚页面；点过地图（鼠标还在地图上）或按住 Ctrl 才缩放
    let armed = false;
    const arm = () => (armed = true);
    const disarm = () => (armed = false);
    const wheel = (e: WheelEvent) => {
      if (!(armed || e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      viewRef.current.span = Math.min(400, Math.max(3, viewRef.current.span * (e.deltaY > 0 ? 1.15 : 1 / 1.15)));
    };
    mapEl.addEventListener("pointerdown", down);
    mapEl.addEventListener("pointermove", move);
    mapEl.addEventListener("pointerup", up);
    mapEl.addEventListener("pointercancel", up);
    mapEl.addEventListener("wheel", wheel, { passive: false });
    mapEl.addEventListener("pointerdown", arm);
    mapEl.addEventListener("pointerleave", disarm);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      mapEl.removeEventListener("pointerdown", down);
      mapEl.removeEventListener("pointermove", move);
      mapEl.removeEventListener("pointerup", up);
      mapEl.removeEventListener("pointercancel", up);
      mapEl.removeEventListener("wheel", wheel);
      mapEl.removeEventListener("pointerdown", arm);
      mapEl.removeEventListener("pointerleave", disarm);
      window.removeEventListener("pagehide", freeGl);
      // 只在离开页面时强制丢掉 3D：同一个画布重建时还要用这份 3D，丢了就只能截出全黑的图
      camR.dispose();
      mapR?.dispose();
      propsRef.current = null;
      productShotRef.current = null;
      productPointsRef.current = null;
      screenToFloor.current = null;
      drawRef.current = null;
      renderFramesRef.current = null;
    };
  }, [captureOnly, glbUrl, productSize, productLengthCm, novice, productLen, productHeight, productWidth, rideKind]);

  useEffect(() => {
    const g = propsRef.current;
    if (!g) return;
    g.clear();
    if (shotItems) {
      g.add(buildScene(shotItems));
      return;
    }
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    for (const p of shotProps) {
      const lo = toV(p.lo);
      const hi = toV(p.hi);
      const m = new THREE.Mesh(boxGeo, new THREE.MeshLambertMaterial({ color: new THREE.Color(p.rgb?.[0] ?? 0.5, p.rgb?.[1] ?? 0.5, p.rgb?.[2] ?? 0.5) }));
      m.scale.set(Math.max(Math.abs(hi.x - lo.x), 0.01), Math.max(Math.abs(hi.y - lo.y), 0.01), Math.max(Math.abs(hi.z - lo.z), 0.01));
      m.position.set((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, (lo.z + hi.z) / 2);
      g.add(m);
    }
  }, [shotProps, shotItems]);

  const idx = shots.findIndex((s) => s.code === code);
  const prev = idx > 0 ? shots[idx - 1] : null;
  const diff = prev ? angleDiff(heading(layout), heading(prev.edited ?? prev.original)) : null;
  const camHeight = layout.camPos[2];
  const dist = Math.hypot(layout.lookAt[0] - layout.camPos[0], layout.lookAt[1] - layout.camPos[1]);
  const exportGreybox = async () => {
    if (!shot.cameraExport || shot.needsCapture || !renderFramesRef.current || dirty || otherDirty || exportState?.busy) return;
    const exportPath = cleanCameraPath(path);
    if (!exportPath) return;
    const { url, revision } = shot.cameraExport;
    const existing = exportState?.code === code && exportState?.ready;
    const status = (message: string, busy = false, ready = Boolean(existing)) => setExportState({ code, status: message, busy, ready });
    setPlaying(false);
    status("正在生成 3D 预览视频…", true);
    try {
      const batch = crypto.randomUUID();
      let data = new FormData();
      let bytes = 0;
      let batchBytes = 0;
      let offset = 0;
      const upload = async (next: number, last: boolean) => {
        if (offset === 0) {
          data.set("cameraPath", JSON.stringify(exportPath));
          if (layout.sceneMotion) data.set("sceneMotion", JSON.stringify(layout.sceneMotion));
        }
        const response = await fetch(url, { method: "POST", headers: { "x-camera-revision": revision, "x-camera-batch": batch, "x-camera-offset": String(offset) }, body: data });
        const result = await response.json().catch(() => null);
        if (!response.ok || (last ? !result?.ok : result?.next !== next)) throw new Error(result?.error ?? "3D 预览视频未导出，请重试");
        offset = next;
        batchBytes = 0;
        data = new FormData();
      };
      await renderFramesRef.current(exportPath, async (frame, i, count) => {
        bytes += frame.size;
        if (bytes > MAX_CAMERA_UPLOAD) throw new Error("3D 预览视频太大，请缩短镜头后再试");
        if (batchBytes + frame.size > MAX_CAMERA_BATCH - 128 * 1024) await upload(i, false);
        data.append("frame", frame, `${i}.png`);
        batchBytes += frame.size;
        if (i === count - 1) {
          status("正在上传并合成 MP4…", true);
          await upload(count, true);
        } else if ((i + 1) % 6 === 0) status(`正在生成 3D 预览视频 ${i + 1}/${count}…`, true);
      });
      status("3D 预览视频和开头、结尾图片已保存。", false, true);
    } catch (e) {
      status(e instanceof Error ? e.message : "3D 预览视频未导出，请重试");
    }
  };

  const save = (data: SetLayout | null) =>
    start(async () => {
      if (timelineShot.current.locked) return;
      if (data) data = cameraStart(data, Boolean(shot.selfie));
      if (data && dirty) data = { ...data, source: `手动调整（${new Date().toLocaleString("zh-CN", { hour12: false })}）` };
      const writeLayout = () => onSave ? onSave(code, data) : saveSetLayoutAction(projectId, episode, code, data);
      if (data && onCapture) {
        let png: string;
        const withAngle = onCaptureProduct && glbUrl && data.bike ? onCaptureProduct : undefined;
        try {
          if (drawError) throw new Error(drawError);
          if (data.bike && modelError) throw new Error(modelError);
          if (data.bike && !modelReady) throw new Error("产品 3D 模型还在加载，等画面出现后再点保存");
          if (!drawRef.current || !camCanvas.current?.clientWidth) throw new Error("浏览器没有画出 3D，请刷新页面再试");
          previewRef.current = null;
          setPlaying(false);
          if (placeholderProduct) proxyRef.current?.(true);
          try {
            drawRef.current(cameraPose(data));
            png = camCanvas.current.toDataURL("image/png");
          } finally {
            proxyRef.current?.(false);
          }
          if (png === "data:,") throw new Error("浏览器没有画出 3D，请刷新页面再试");
        } catch (e) {
          const why = e instanceof Error ? e.message : "浏览器没截到 3D 画面，请刷新页面再试";
          setMsg(why);
          onCaptureFinished?.(code, why);
          return;
        }
        const product = withAngle ? productShotRef.current?.() : null;
        const { error } = await short3dSave({
          layout: writeLayout,
          composition: () => onCapture(code, png),
          angle: withAngle ? async () => product ? withAngle(code, product) : { error: "浏览器没截到产品图，请刷新页面再试" } : undefined,
        });
        setMsg(error ?? (novice ? "这一镜的摆位已保存。" : "机位和 3D 构图都已保存。点左上「← 回到镜头」确认构图，或点上面的下一镜接着摆"));
        if (!error) setDirty(false);
        onCaptureFinished?.(code, error);
        return;
      }
      const r = await writeLayout();
      if (r.error) return setMsg(r.error);
      setMsg(data ? "已保存为你的修改（原始数据保留着）" : "已恢复成当时的数据");
      if (!data) setLayout(shot.original);
      setDirty(false);
      router.refresh();
    });

  // 短视频：以前整镜清空（人偶、改过的人和车全没了）；现在只放回相机
  const resetCam = () => {
    const o = shot.original;
    update({ camPos: o.camPos, lookAt: o.lookAt, lens: o.lens });
    setMsg(layout.cameraPath ? "相机放回自动位置了。点「记一个关键帧」保存这个时间点的镜头位置。" : "相机放回自动位置了，人和车没动；点「保存」才生效");
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  const autoDone = useRef(false);
  useEffect(() => {
    if (!autoCapture || autoDone.current || !onCapture || shot.locked || (!modelReady && !modelError && !drawError && layout.bike)) return;
    autoDone.current = true;
    // 保存后页面会刷新、组件会重建：同一镜两分钟内只自动保存一次，防止循环
    const k = `autocap:${code}:${new URLSearchParams(window.location.search).get("run") ?? ""}`;
    if (Date.now() - Number(sessionStorage.getItem(k) ?? 0) < 120_000) return;
    sessionStorage.setItem(k, String(Date.now()));
    window.history.replaceState(window.history.state, "", `?shot=${code}`);
    setMsg("正在自动更新 3D 构图…");
    window.dispatchEvent(new Event("pd-auto-saving"));
    // 等左边自动摆人 / 扶车 / 推近机位都合进来，再存当前画面
    setTimeout(() => saveRef.current(layoutRef.current), 2500);
  }, [autoCapture, onCapture, shot.locked, modelReady, modelError, drawError, code, layout]);

  useEffect(() => {
    onDirty?.(dirty);
  }, [dirty, onDirty]);
  useEffect(() => {
    onLayoutChange?.(layout);
  }, [layout, onLayoutChange]);
  useEffect(() => {
    if (!trial) onCam?.({ camPos: layout.camPos, lookAt: layout.lookAt, lens: layout.lens });
  }, [layout.camPos, layout.lookAt, layout.lens, onCam, trial]);
  useEffect(() => {
    if (!camSet || shot.locked) return;
    previewRef.current = null;
    setPlaying(false);
    setLayout((l) => rebaseCameraPath({ ...l, ...cameraPose(camSet) }, l, Boolean(shot.selfie)));
    setDirty(true);
  }, [camSet, shot.locked, shot.selfie]);
  useEffect(() => {
    if (!live) return;
    setLayout((l) => ({ ...l, figures: live.figures, figure: live.figures.length > 0, bike: live.bike, bikeYaw: live.bikeYaw, ...(live.bikeLift === undefined ? {} : { bikeLift: live.bikeLift, bikePitch: live.bikePitch, bikeRoll: live.bikeRoll, bikeGround: live.bikeGround }) }));
  }, [live]);
  useEffect(() => {
    if (!captureSignal || !onCapture || shot.locked) return;
    setMsg("正在更新 3D 构图…");
    const t = setTimeout(() => saveRef.current(layoutRef.current), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [captureSignal]);
  useEffect(() => {
    const s = activeCode && activeCode !== code ? shots.find((x) => x.code === activeCode) : undefined;
    if (s) pick(s, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCode]);

  const more = (
    <>
          <Slider label="看向点高度" value={layout.lookAt[2]} min={-2} max={20} step={0.05} unit="米" onChange={(v) => update({ lookAt: [layout.lookAt[0], layout.lookAt[1], v] })} />
          {layout.bike ? <Slider label="产品朝向" value={layout.bikeYaw ?? 0} min={-180} max={180} step={1} unit="°" onChange={(v) => update({ bikeYaw: v })} /> : null}
          {layout.bike ? (
            <>
              <Slider label="产品离地高度" value={layout.bikeLift ?? 0} min={0} max={1.5} step={0.05} unit="米" onChange={(v) => update({ bikeLift: v })} />
              <Slider label="产品俯仰（车头抬起为正）" value={layout.bikePitch ?? 0} min={-90} max={90} step={1} unit="°" onChange={(v) => update({ bikePitch: v })} />
              <Slider label="产品侧倾" value={layout.bikeRoll ?? 0} min={-180} max={180} step={1} unit="°" onChange={(v) => update({ bikeRoll: v })} />
              <div className="flex flex-wrap gap-1 text-[11px]">
                {(
                  [
                    ["平放", 0, 0, 0],
                    ["侧倒在地", 0.12, 0, 85],
                    ["斜靠（侧倾 18°）", 0, 0, 18],
                    ["车头抬起", 0, 25, 0],
                    ["提起来", 0.45, 0, 0],
                  ] as const
                ).map(([n, lift, pitch, roll]) => (
                  <button key={n} type="button" className="rounded border border-white/15 px-2 py-0.5 text-neutral-300 hover:border-amber-400/60" onClick={() => update({ bikeLift: lift, bikePitch: pitch, bikeRoll: roll })}>
                    {n}
                  </button>
                ))}
              </div>
            </>
          ) : null}
    </>
  );
  const cameraButton = "rounded border border-white/15 px-2 py-1 text-neutral-200 hover:border-amber-400/60 disabled:opacity-40";
  const togglePlayback = () => {
    if (playing) return setPlaying(false);
    if (timelineTime >= 1) scrub(0);
    else previewRef.current = timelineTime;
    setPlaying(true);
  };
  const previewOnce = () => {
    scrub(0);
    setPlaybackId((value) => value + 1);
    setPlaying(true);
  };
  const dims = [productLen ?? 0.8, productHeight ?? 0.6, productWidth ?? 0.36] as const;
  const autoFrame = () => {
    if (shot.noviceAuto) {
      setLayout(shot.noviceAuto);
      setDirty(true);
      recenter(shot.noviceAuto);
      scrub(0);
      setMsg("已按故事恢复人物、产品和相机。满意后点「保存这一镜」。");
      return;
    }
    const fitted = autoFrameNovice(layout, ...dims, shotItems ?? [], noviceKeepGround);
    if (fitted === layout) {
      scrub(0);
      return;
    }
    update({ ...cameraPose(fitted), cameraPath: fitted.cameraPath });
    recenter(fitted);
    scrub(0);
    setMsg("已调整相机画面。满意后点「保存这一镜」。");
  };
  const applyCameraPreset = async (kind: SetMove["kind"]) => {
    if (!kind || (!novice && layout.cameraPath && !await askConfirm("套用预设会替换已有关键帧，继续吗？"))) return;
    const start = cameraStart(layout, Boolean(shot.selfie));
    const move = { kind, amount: kind === "static" ? 0 : 0.5 };
    const fit = novice && start.bike && !trial && !shot.selfie;
    const base = fit ? frameNoviceLayout(start, ...dims) : start;
    update({ ...cameraPose(base), move, cameraPath: fit ? noviceCameraPreset(base, move, ...dims) : cameraPreset(base, move, shot.selfie) });
    if (novice) previewOnce();
    else scrub(0);
  };
  const currentAction = noviceActionOf(motionKeys);
  const contact = novice ? noviceStagePose(layout) : null;
  const motionIssues = novice ? noviceMotionIssues(layout, rigUse, dims) : null;
  const holder = contact?.figures.some((f) => gripCount(f, contact, rigUse) === 2 && !motionIssues?.lostGrip.has(f.id) && !motionIssues?.overlap.has(f.id));
  const productPose = target === "product" && contact?.bike ? contact.figures.some((f) => f.onProduct) ? "骑行" : holder ? "扶住车把" : "" : "";
  const missingGrip = rideKind !== "other" && contact?.bike && contact.figures.some((f) =>
    noviceWantsGrip(f) ? gripCount(f, contact, rigUse) < 2 : wantsSeat(f) && !touchesSeat(f, contact, rigUse));
  const currentMove = shot.selfie ? "static" : layout.move?.kind ?? "";
  const selectedFigure = figuresOf(layout).find((f) => `figure:${f.id}` === selectedObject);
  const selectedLabel = selectedObject === "camera" ? "相机" : selectedObject === "product" ? "产品" : selectedFigure?.kind === "adult" ? "大人" : "小孩";
  const applyActionPreset = (action: keyof typeof NOVICE_ACTIONS) => {
    if (!Object.hasOwn(NOVICE_ACTIONS, action) || action === currentAction || !target) return;
    const tracks = (layout.sceneMotion ?? []).filter((track) => track.target !== target);
    const keys = noviceActionKeys(action);
    if (keys.length) tracks.push({ target, keys });
    const sceneMotion = tracks.length ? tracks : undefined;
    const issues = noviceMotionIssues({ ...layout, sceneMotion }, rigUse, dims);
    if (issues.lostGrip.size || issues.overlap.size) {
      setMsg(issues.lostGrip.size ? "这个动作会让手离开车把。请保持人物原位，或改动产品，让人物跟着产品移动。" : "这个动作会让人物与产品重叠。请先拉开距离，再试一次。");
      return;
    }
    setMsg("");
    update({ sceneMotion });
    previewOnce();
  };
  const alignment = (
    shot.firstFrameUrl && layout.bike ? <FirstFrameFraming key={shot.firstFrameUrl} url={shot.firstFrameUrl}
      disabled={!modelReady || Boolean(modelError || drawError || exportState?.busy)}
      onFit={(box) => {
        const points = productPointsRef.current?.(layout) ?? [];
        const pose = fitProductFraming(points, path.keys[0], layout.aspect, box);
        if (!pose) return "没能算出这个构图，请重新框选产品。";
        const selfie = Boolean(shot.selfie);
        const fitted = alignCameraStart(layout, path, pose, selfie);
        if (!cleanCameraPath(fitted.cameraPath)) return "框选的位置超出了可用的机位范围。";
        const projected = projectProduct(points, sampleCamera(fitted, fitted.cameraPath!, 0, seconds, code, false), layout.aspect);
        if (!projected || framingError(projected, box) > 0.035) return "这个框与模型能拍到的形状差别太大，请重新框选或手动调整机位。";
        setLayout(fitted);
        if (!trial) setDirty(true);
        scrub(0);
        return "已对齐镜头开头。可以预览或微调。";
      }} /> : null
  );
  const greybox = (
    <div className="space-y-1 border-t border-white/10 pt-2">
      <button type="button" className={cameraButton} onClick={exportGreybox} disabled={!shot.cameraExport || shot.needsCapture || dirty || otherDirty || pending || Boolean(exportState?.busy) || Boolean(drawError) || Boolean(layout.bike && (!modelReady || modelError))}>导出 3D 预览视频（灰色模型）和首尾图片</button>
      {!shot.cameraExport || shot.needsCapture || dirty || otherDirty ? <p>请先保存 3D 构图，再导出。</p> : null}
      {exportState?.code === code ? <p role="status">{exportState.status}</p> : null}
      {shot.cameraExport && !dirty && !otherDirty && (shot.cameraExport.ready || (exportState?.code === code && exportState.ready)) ? (
        <div className="flex flex-wrap gap-2 text-amber-300">
          {([["video", "下载 MP4"], ["start", "下载开头图片"], ["end", "下载结尾图片"]] as const).map(([file, label]) => <a key={file} href={`${shot.cameraExport!.url}&file=${file}`} download className="hover:underline">{label}</a>)}
        </div>
      ) : null}
    </div>
  );
  const controls = (
    <>
        <fieldset disabled={Boolean(compact && shot.locked && !trial)} className={`min-w-0 space-y-3 rounded-xl border border-white/10 bg-neutral-900/70 p-4 ${compact && shot.locked && !trial ? "opacity-60" : ""}`}>
          {compact ? <p className="text-sm font-medium text-white">相机</p> : null}
          <Slider label="焦段" value={layout.lens} min={12} max={200} step={1} unit="mm" onChange={(v) => update({ lens: v })} />
          <Slider label="机位高度" value={camHeight} min={0.05} max={Math.max(4, Math.ceil(camHeight))} step={0.05} unit="米" onChange={(v) => update({ camPos: [layout.camPos[0], layout.camPos[1], v] })} />
          {compact ? (
            <>
              <Slider label="看向点高度" value={layout.lookAt[2]} min={-2} max={20} step={0.05} unit="米" onChange={(v) => update({ lookAt: [layout.lookAt[0], layout.lookAt[1], v] })} />
              <div>
                <button type="button" disabled={pending || (!shot.edited && !dirty) || Boolean(shot.locked)} onClick={resetCam} title="只把相机放回自动位置，人和车不动；点保存才生效" className="rounded-lg border border-white/15 px-3 py-1 text-sm text-neutral-300 disabled:opacity-40">
                  恢复自动机位
                </button>
                <button type="button" disabled={pending || Boolean(shot.locked)} onClick={() => {
                  const framed = frameShot(layout, opRef.current !== null ? (OP_POSES.find((p) => p.id === parseOp(opRef.current ?? undefined).pose)?.lo ?? 0) : 0, productLen, productHeight ?? rig?.gripY, productWidth);
                  update(rebaseCameraPath({ ...layout, ...framed }, layout, Boolean(shot.selfie)));
                }} title="完整拍清人和产品、四边留安全距离，再减少地面留白" className="ml-2 rounded-lg border border-amber-400/40 px-3 py-1 text-sm text-amber-200 disabled:opacity-40">
                  按构图规则对准
                </button>
              </div>
            </>
          ) : (
            more
          )}
          {compact ? null : (
            <>
          <div className="space-y-1 border-t border-white/10 pt-3 text-xs">
            <p className="text-neutral-400">
              镜头朝向 <span className="text-white">{heading(layout).toFixed(0)}°</span>（北 0°，东 90°） · 到看向点 {dist.toFixed(1)} 米
            </p>
            {diff !== null && prev ? (
              <p className={diff >= 30 ? "text-emerald-300" : "text-amber-300"}>
                和上一镜 {codePrefix}
                {prev.code} 的角度差 {diff.toFixed(0)}°{diff >= 30 ? "，够了" : "：不到 30°，直接切会像跳帧（除非景别差 2 倍以上）"}
              </p>
            ) : null}
            <p className="text-neutral-500">数据来源：{shot.edited ? shot.edited.source || "手动调整" : shot.original.source}</p>
          </div>
          <div className="flex flex-wrap gap-2 border-t border-white/10 pt-3">
            <button type="button" disabled={(!dirty && !(onSave && (!shot.edited || shot.needsCapture))) || pending || Boolean(shot.locked)} onClick={() => save(layout)} className="rounded-lg bg-amber-400 px-3 py-1 text-sm font-medium text-black disabled:opacity-40">
              {onCapture ? "保存机位 + 3D 构图" : "保存我的修改"}
            </button>
            <button type="button" disabled={pending || (!shot.edited && !dirty) || Boolean(shot.locked)} onClick={onSave ? resetCam : () => save(null)} className="rounded-lg border border-white/15 px-3 py-1 text-sm text-neutral-300 disabled:opacity-40">
              {onSave ? "恢复自动机位" : "恢复当时的数据"}
            </button>
          </div>
            </>
          )}
          {msg ? <p className="text-xs text-sky-200">{msg}</p> : null}
          {compact ? null : (
          <p className="text-[11px] leading-relaxed text-neutral-500">
            {onCapture ? "在这里怎么改都不花钱。每个镜头调完都要点“保存机位 + 3D 构图”，之后回工作台确认构图；生成首帧前会先问你。" : "在这里怎么改都不花钱。改完不会自动重新出图：按新布景出 Blender 构图和首帧，下一轮接进来，出图前会先问你。"}
          </p>
          )}
        </fieldset>
        {onSave && !captureOnly ? (
          <section className="mt-3 space-y-2 rounded-xl border border-white/10 bg-neutral-900/70 p-4 text-xs text-neutral-400">
            <h3 className="text-sm font-medium text-white">{trial ? "镜头移动时间轴 · 试拍" : "镜头移动时间轴"}</h3>
            {trial ? <p className="text-amber-200">{shot.accepted ? "已采用的镜头" : "已锁定的镜头"}：这里改的镜头移动和人物、产品动作只用于试拍导出，不会改已保存的构图或已采用的视频。切换镜头或刷新会丢弃试拍草稿。</p> : null}
            {shot.selfie ? <p>对镜讲解用架好的手机，机位固定。</p> : null}
            <Slider label="预览时间" value={timelineTime * seconds} min={0} max={seconds} step={0.001} unit="秒" onChange={(v) => scrub(v / seconds)} />
            <div className="flex flex-wrap gap-1">
              <button type="button" className={cameraButton} onClick={togglePlayback}>{playing ? "暂停" : "▶ 预览镜头移动"}</button>
              {(!shot.locked || trial) && !shot.selfie ? <>
                <button type="button" className={cameraButton} onClick={() => editAt(timelineTime)}>调整此刻机位</button>
                <button type="button" className={cameraButton} onClick={recordKey} disabled={path.keys.length >= MAX_CAMERA_KEYS && !path.keys.some((k) => k.time === Math.round(timelineTime * 1000) / 1000)}>记一个关键帧</button>
              </> : null}
            </div>
            {!shot.locked || trial ? <>
              {alignment}
              {!shot.selfie ? <>
              <p>拖到想拍的时间，点「调整此刻机位」，再拖地图上的机位和看向点、调整焦段。点「记一个关键帧」才会记下这个机位；{trial ? "改完直接导出 3D 预览视频。" : "改完点页面顶部的保存。"}</p>
              <label className="flex flex-wrap items-center gap-2">镜头移动方式
                <select value="" onChange={(e) => void applyCameraPreset(e.target.value as SetMove["kind"])} className="rounded border border-white/10 bg-neutral-950 px-2 py-1 text-white">
                  <option value="">选择后套用</option>
                  {MOVES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </label>
              <Slider label="手感（0 三脚架 · 1 走着拍）" value={path.feel} min={0} max={1} step={0.05} unit="" onChange={(feel) => {
                update({ cameraPath: { ...path, feel } });
                scrub(timelineTime);
              }} />
              </> : null}
            </> : null}
            <ol className="max-h-44 space-y-1 overflow-y-auto">
              {path.keys.map((key, i) => (
                <li key={key.time} className="flex flex-wrap items-center gap-1">
                  <button type="button" className={cameraButton} onClick={() => shot.locked && !trial ? scrub(key.time) : editAt(key.time)}>第 {i + 1} 帧{shot.locked && !trial ? ` · ${(key.time * seconds).toFixed(2)} 秒` : ""}</button>
                  {(!shot.locked || trial) && !shot.selfie ? <>
                    <label>
                      <input type="number" aria-label={`第 ${i + 1} 帧时间（秒）`} className="w-16 rounded border border-white/10 bg-neutral-950 px-1 py-1 text-white" min={0} max={seconds} step="any" defaultValue={Number((key.time * seconds).toFixed(3))} onBlur={(e) => {
                        const value = e.currentTarget.valueAsNumber;
                        const time = Math.round(value / seconds * 1000) / 1000;
                        if (!Number.isFinite(time) || time < 0 || time > 1 || path.keys.some((k) => k.time === time)) {
                          e.currentTarget.value = String(Number((key.time * seconds).toFixed(3)));
                          return;
                        }
                        changeKeys(path.keys.map((k) => k === key ? { ...key, time } : k));
                        scrub(time);
                      }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /> 秒
                    </label>
                    <button type="button" className={cameraButton} aria-label={`删除第 ${i + 1} 帧`} disabled={path.keys.length <= 1} onClick={() => {
                      changeKeys(path.keys.filter((k) => k !== key));
                      scrub(timelineTime);
                    }}>删除</button>
                  </> : null}
                </li>
              ))}
            </ol>
            {(!shot.locked || trial) && target ? <details className="space-y-2 border-t border-white/10 pt-2">
              <summary className="cursor-pointer text-white">人物和产品动作</summary>
              <p>拖到想修改的时间，选择对象。调整位置或转向会在这一刻记一帧。坐在产品上的人偶跟着产品走。</p>
              <label>对象 <select value={target} onChange={(e) => setMotionTarget(e.target.value)} className="rounded bg-neutral-950 px-2 text-white">
                {motionTargets.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select></label>
              <fieldset disabled={!canRecordMotion || Boolean(exportState?.busy)} className="space-y-1">
                <Slider label="左右移动" value={motionPose.x} min={-20} max={20} step={0.05} unit="米" onChange={(x) => recordMotion({ x })} />
                <Slider label="前后移动" value={motionPose.y} min={-20} max={20} step={0.05} unit="米" onChange={(y) => recordMotion({ y })} />
                <Slider label="抬高" value={motionPose.z} min={0} max={3} step={0.05} unit="米" onChange={(z) => recordMotion({ z })} />
                <Slider label="转向" value={motionPose.yaw} min={-360} max={360} step={1} unit="°" onChange={(yaw) => recordMotion({ yaw })} />
                <button type="button" className={cameraButton} onClick={() => recordMotion()}>记一帧动作</button>
              </fieldset>
              <ol className="max-h-36 space-y-1 overflow-y-auto">
                {motionKeys.map((k) => <li key={k.time} className="flex gap-2">
                  <button type="button" className={cameraButton} onClick={() => scrub(k.time)}>跳到</button>
                  <label><input type="number" aria-label={`动作关键帧 ${(k.time * seconds).toFixed(2)} 秒`} className="w-16 rounded bg-neutral-950 px-1 py-1 text-white" min={0} max={seconds} step="any" defaultValue={Number((k.time * seconds).toFixed(3))} onBlur={(e) => {
                    const value = Math.round((e.currentTarget.valueAsNumber / seconds) * 1000) / 1000;
                    if (!Number.isFinite(value) || value < 0 || value > 1 || motionKeys.some((key) => key.time === value)) {
                      e.currentTarget.value = String(Number((k.time * seconds).toFixed(3)));
                      return;
                    }
                    changeMotion(motionKeys.map((key) => key === k ? { ...k, time: value } : key), value);
                  }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /> 秒</label>
                  <button type="button" className={cameraButton} aria-label={`删除 ${(k.time * seconds).toFixed(2)} 秒的动作`} onClick={() => changeMotion(motionKeys.filter((m) => m !== k), motionTime)}>删除</button>
                </li>)}
              </ol>
            </details> : null}
            {greybox}
            {moveExtra?.(code, Boolean(shot.locked), { layout, setCamH: (h) => update({ camPos: [layout.camPos[0], layout.camPos[1], h] }) })}
          </section>
        ) : null}
    </>
  );
  return (
    <div className="space-y-4">
      {compact || novice ? null : (
        <>
      <div className="flex flex-wrap gap-2">
        {shots.map((s) => (
          <button
            key={s.code}
            type="button"
            onClick={() => pick(s)}
            className={`rounded-lg border px-3 py-1 text-sm ${s.code === code ? "border-amber-400/60 bg-amber-400/10 text-amber-200" : "border-white/10 text-neutral-400 hover:bg-white/5"}`}
          >
            {s.label ?? `${codePrefix}${s.code}`}
            {s.edited ? <span className="ml-1 text-[10px] text-sky-300">已改</span> : null}
            {s.locked ? <span className="ml-1 text-[10px] text-neutral-500">锁</span> : null}
          </button>
        ))}
      </div>
      <p className="text-sm text-neutral-300">{shot.title}</p>
      {shot.locked ? <p className="rounded-md bg-amber-400/10 px-3 py-1.5 text-xs text-amber-200">{shot.locked}</p> : null}
        </>
      )}

      <div className={novice ? "nv-view-pair" : compact ? "grid items-start gap-3" : "grid gap-4 xl:grid-cols-2"}>
        <figure>
          <figcaption className="mb-1 text-xs text-neutral-400">{novice ? "相机画面 · 实时预览" : "摄影机画面（按当时的机位、焦段实时算）"}</figcaption>
          <canvas ref={camCanvas} data-camera={novice || undefined} data-model-ready={novice && glbUrl && modelReady ? "true" : undefined} className={`${layout.aspect < 1 ? "mx-auto max-w-sm" : ""} w-full rounded-lg border border-white/10 bg-black`} style={{ aspectRatio: String(layout.aspect) }} />
        </figure>
        {(() => {
          const map = (
        <figure>
          <figcaption className="mb-1 text-xs text-neutral-400">
            {novice ? (shot.locked ? "3D 摆位 · 拖空白处转视角。" : selectedObject === "camera" ? "已选相机 · 拖手柄调整，右边即时预览。" : selectedFigure?.onProduct && layout.bike ? `已选${selectedLabel} · 拖人物手柄会把人物从产品上移开。` : selectedObject ? `已选${selectedLabel} · 拖手柄平移、转向或升降。` : "点人物、产品或相机，就能拖手柄调整。拖空白处转视角。") : <>俯视地图：拖<span className="text-amber-300">黄点</span>挪机位，拖<span className="text-sky-300">蓝点</span>改看向哪里
            {layout.bike && !shot.locked ? <>，拖<span className="text-rose-300">红点</span>挪车</> : null}；拖空白处平移。缩放：按住 Ctrl 滚轮，或点右上角 + / −。上方是北</>}
          </figcaption>
          <div className="relative">
            <canvas ref={mapCanvas} data-world={novice || undefined} className={`aspect-[2.33] w-full cursor-crosshair touch-none rounded-lg border bg-black ${camOut ? "border-rose-500" : "border-white/10"}`} />
            {novice && selectedObject && !shot.locked ? <>
              <span ref={handleAnchor} className="nv-handle-pin" aria-hidden="true" />
              <div ref={handleBox} className="nv-handles" role="group" aria-label={`${selectedLabel}调整手柄`}>
                {SCENE_HANDLES.slice(0, selectedObject === "camera" ? 6 : 3).map(({ id, label, icon }) => <button
                  key={id} type="button" data-handle={id} aria-label={`${selectedLabel}：${label}`} disabled={pending}
                  onPointerDown={(e) => dragHandleStart(e, id)} onPointerMove={dragHandleMove}
                  onPointerUp={dragHandleEnd} onPointerCancel={dragHandleEnd} onLostPointerCapture={dragHandleEnd}
                  onKeyDown={(e) => {
                    const x = e.key === "ArrowRight" ? 0.08 : e.key === "ArrowLeft" ? -0.08 : 0;
                    const y = e.key === "ArrowUp" ? 0.08 : e.key === "ArrowDown" ? -0.08 : 0;
                    if (!x && !y) return;
                    e.preventDefault();
                    const next = dragSceneObject(layout, selectedObject, id, { x, y, across: x, up: y });
                    update(next);
                    setTimelineTime(0);
                  }}>
                  <span aria-hidden="true">{icon}</span>{label}
                </button>)}
              </div>
            </> : null}
            <div className="absolute right-2 top-2 flex gap-1 text-xs">
              <button type="button" aria-label="放大地图" className="rounded bg-black/70 px-2 py-1 text-white hover:bg-black" onClick={() => (viewRef.current.span = Math.max(3, viewRef.current.span / 1.25))}>
                +
              </button>
              <button type="button" aria-label="缩小地图" className="rounded bg-black/70 px-2 py-1 text-white hover:bg-black" onClick={() => (viewRef.current.span = Math.min(400, viewRef.current.span * 1.25))}>
                −
              </button>
              {novice ? <button type="button" className="nv-button" onClick={() => recenter(layout)}>聚焦摆位</button> : null}
              <button type="button" className="rounded bg-black/70 px-2 py-1 text-white hover:bg-black" onClick={() => recenter(layout, shotItems, true)}>
                回到全景
              </button>
            </div>
          </div>
          {camOut ? (
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-rose-300">
              {camOut}
              {outside && !(compact && shot.locked) ? (
                <button type="button" className="rounded border border-rose-400/50 px-2 py-0.5 text-rose-200" onClick={() => update({ camPos: [outside.inside[0], outside.inside[1], layout.camPos[2]] })}>
                  放回房间里
                </button>
              ) : null}
            </p>
          ) : null}
        </figure>
          );
          return compact ? (
            <details className="text-xs text-neutral-400">
              <summary className="cursor-pointer select-none">手动调整：俯视地图（拖点挪机位）</summary>
              {map}
            </details>
          ) : map;
        })()}
      </div>

      {novice ? <>
        <div className="nv-row flex-wrap">
          {motionTargets.length > 1 ? <label>动作对象 <select value={target} onChange={(e) => setMotionTarget(e.target.value)}>{motionTargets.map(({ id, label }) => <option value={id} key={id}>{label}</option>)}</select></label> : null}
          <label>动作{target ? ` · ${motionTargets.find((item) => item.id === target)?.label ?? ""}` : ""} <select value={currentAction} data-novice-action disabled={!target || Boolean(shot.locked) || pending} onChange={(e) => applyActionPreset(e.target.value as keyof typeof NOVICE_ACTIONS)}>
            {currentAction === "custom" ? <option value="custom" disabled>{productPose || "自定义动作"}</option> : null}
            {Object.entries(NOVICE_ACTIONS).map(([id, { label, description }]) => <option value={id} key={id}>{label} · {description}（{seconds} 秒）</option>)}
          </select><span className="nv-sub">{productPose && (currentAction === "still" || currentAction === "custom") ? `${productPose} · ` : ""}
            {currentAction === "custom" ? "沿用这一镜原有动作" : NOVICE_ACTIONS[currentAction].description}{target ? `（${seconds} 秒）` : ""}</span></label>
          <label>运镜 <select value={currentMove} data-novice-move disabled={Boolean(shot.locked || shot.selfie) || pending} onChange={(e) => void applyCameraPreset(e.target.value as SetMove["kind"])}>
            {!currentMove ? <option value="">选择镜头移动方式</option> : null}
            {MOVES.map((m) => <option key={m.id} value={m.id}>{m.label} · {NOVICE_MOVE_DESCRIPTIONS[m.id]}（{seconds} 秒）</option>)}
          </select><span className="nv-sub">{currentMove ? `${NOVICE_MOVE_DESCRIPTIONS[currentMove]}（${seconds} 秒）` : "选一种方式，立即播放一次"}</span></label>
          <button type="button" className="nv-button" onClick={togglePlayback}>{playing ? "暂停" : "▶ 播放预览"}</button>
          {!shot.locked && !shot.selfie && (layout.bike || figuresOf(layout).length > 0) ? <button type="button" className="nv-button" disabled={pending} onClick={autoFrame}>一键摆好</button> : null}
          {!shot.locked && (dirty || !shot.edited || shot.needsCapture) ? <button type="button" className="nv-primary" disabled={pending} onClick={() => save(layout)}>{pending ? "正在保存…" : "保存这一镜"}</button> : null}
        </div>
        {msg || drawError || modelError ? <p className="nv-sub" role="status">{drawError || modelError || msg}</p> : null}
        {motionIssues?.overlap.size || motionIssues?.lostGrip.size || missingGrip ? <p className="nv-error">
          {motionIssues?.overlap.size ? "人物之间或人物与产品可能重叠。" : ""}{motionIssues?.lostGrip.size || missingGrip ? "人物的手没有持续接触车把或车座。" : ""}可点「一键摆好」或手动调整。
        </p> : null}
        {(!shot.locked && alignment) || shot.cameraExport ? <details className="nv-sub">
          <summary>更多预览工具</summary>
          {!shot.locked ? alignment : null}
          {shot.cameraExport ? greybox : null}
        </details> : null}
      </> : <div className={compact ? "space-y-3" : "grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]"}>
        {controlsSlot ? createPortal(controls, controlsSlot) : controls}
        <details open={!compact && !novice} className="min-w-0">
          <summary className="mb-2 cursor-pointer select-none text-xs text-neutral-400">{compact ? "历史结果" : "当时按这个布景出来的结果（对照看 3D 数据怎么变成画面）"}</summary>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {shot.refs.map((r) =>
              r.video ? (
                <figure key={r.url ?? r.fileId} className="w-80 shrink-0">
                  <video src={r.url ?? `/api/library/${r.fileId}`} controls preload="metadata" className="w-full rounded border border-white/10 bg-black" />
                  <figcaption className="mt-1 truncate text-[11px] text-neutral-500">{r.label}</figcaption>
                </figure>
              ) : (
                <a key={r.url ?? r.fileId} href={r.url ?? `/api/library/${r.fileId}`} target="_blank" rel="noreferrer" className={`${shot.original.aspect < 1 ? "w-48" : "w-80"} shrink-0`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={r.url ?? `/api/library/${r.fileId}`} alt={r.label} className="w-full rounded border border-white/10 bg-black" />
                  <span className="mt-1 block truncate text-[11px] text-neutral-500">{r.label}</span>
                </a>
              ),
            )}
          </div>
        </details>
      </div>}
    </div>
  );
}
