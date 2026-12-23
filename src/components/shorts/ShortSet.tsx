"use client";

import { useUpdateDraft } from "@/lib/use-update-draft";

import { askConfirm } from "@/components/ConfirmHost";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { saveShortAngleAction, saveShortCompAction, saveShortLayoutAction, setShotFilmerAction, setShotOperatorAction, shotStageAction } from "@/app/short-actions";
import { OperatorPicker } from "@/components/shorts/OperatorPicker";
import { filmerScale } from "@/lib/families";
import type { SetLayout } from "@/lib/production-repo";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ProductRig } from "@/lib/figures";
import { Set3D, type SetShot } from "@/components/production/Set3D";
import { SceneEditor, type ShotBinding } from "@/components/shorts/SceneEditor";
import { ShotSyncBox } from "@/components/shorts/ShotSyncBox";
import { StageEditor, brainDraftKey } from "@/components/shorts/StageEditor";

export interface StageProps {
  locked?: string;
  /** 视频已采用：3D 页不能直接退回构图，要先回镜头「退回返工」 */
  accepted?: boolean;
  layout: SetLayout;
  scene: { id: string; name: string; v: number; theme: string; themeLabel: string };
  items: SceneItem[];
  members?: CastOption[];
  /** 填了 Kimi Key 没有（没填就不让点「让大脑调」） */
  brainReady?: boolean;
  /** 产品长（米） */
  productLen?: number;
  /** 分镜写了「无产品」 */
  noProduct?: boolean;
  /** 这一镜还没在 3D 里保存过：打开时平台先免费修好能修的 */
  fresh?: boolean;
  /** 分镜写的是特写 / 近景 */
  closeUp?: boolean;
  /** 机位栏写了从后面 / 侧后方拍 */
  backCam?: boolean;
  /** 场地和文字对不上（服务端算好） */
  sceneWarn?: string;
  /** 没保存过的镜头：服务端已按固定顺序摆好（挪开的道具、说明） */
  auto?: { moves: { id: string; x: number; y: number }[]; note: string };
}
import type { CastOption } from "@/lib/families";
import { activeItems, type Scene, type SceneItem } from "@/lib/shorts-scenes";
import type { FigureSpec } from "@/lib/figures";
import { autoNext, readAutoRun } from "@/lib/auto-run";

export function ShortSet({
  projectId,
  videoId,
  shots,
  bindings,
  scenes,
  sceneItems,
  glbUrl,
  rig,
  initialCode,
  operators,
  filmers = {},
  autoCapture,
  nextCode,
  modelId,
  stage,
  initialSel,
  placeholderProduct,
}: {
  projectId: string;
  videoId: string;
  shots: SetShot[];
  bindings: ShotBinding[];
  scenes: Scene[];
  sceneItems: Record<string, SceneItem[]>;
  glbUrl: string | null;
  modelId: string | null;
  rig: ProductRig | null;
  initialCode: string;
  /** 每镜拍摄者入镜设置（空 = 不入镜） */
  operators: Record<string, string>;
  /** 每镜谁拿手机：value = 镜头自己设的；h = 现在拿手机的人身高（厘米）；dflt = 视频设定里的人 */
  filmers?: Record<string, { value: string; video?: string; h?: number; dflt: string; options: { id: string; label: string }[] }>;
  autoCapture?: boolean;
  /** 自动保存完这一镜后接着自动保存哪一镜（开头切镜后的第二段） */
  nextCode?: string;
  title: string;
  /** 摆放编辑器每镜要用的数据 */
  stage: Record<string, StageProps>;
  initialSel?: string;
  placeholderProduct?: boolean;
}) {
  const afterCapture = useRef<(() => void) | null>(null);
  const [code, setCode] = useState(shots.some((s) => s.code === initialCode) ? initialCode : shots[0]?.code ?? "");
  const [draft, setDraft] = useState<SceneItem[] | null>(null);
  const [sceneOpen, setSceneOpen] = useState(false);
  const [listSlot, setListSlot] = useState<HTMLElement | null>(null);
  const [propsSlot, setPropsSlot] = useState<HTMLElement | null>(null);
  const [camSlot, setCamSlot] = useState<HTMLElement | null>(null);
  const [camSel, setCamSel] = useState(false);
  const [manual, setManual] = useState(false);
  const [live, setLive] = useState<{ figures: FigureSpec[]; bike?: [number, number]; bikeYaw: number; bikeLift: number; bikePitch: number; bikeRoll: number; bikeGround: number; items: SceneItem[] } | null>(null);
  const [camLive, setCamLive] = useState<Pick<SetLayout, "camPos" | "lookAt" | "lens"> | null>(null);
  const [brainCam, setBrainCam] = useState<(Pick<SetLayout, "camPos" | "lookAt" | "lens"> & { n: number }) | null>(null);
  const [cap, setCap] = useState(0);
  // 一键摆好：顶部写进度；3D 加载慢（外网、电脑慢）时别中途跳走打断保存：开始保存前最多等 4 分钟，开始保存后再等 4 分钟
  const [autoTip, setAutoTip] = useState<string | null>(null);
  useEffect(() => {
    const run = autoCapture ? readAutoRun(videoId) : null;
    if (!run) return;
    setAutoTip(`平台正在自动摆 ${run.labels[run.cur] ?? ""}（第 ${run.ids.indexOf(run.cur) + 1}/${run.ids.length} 镜）：摆人、扶车、修机位、查冲突、保存。不用动，做完自动回到视频页…`);
    let t = setTimeout(() => autoNext(videoId, run.cur, "4 分钟内 3D 没加载好"), 240_000);
    const saving = () => {
      clearTimeout(t);
      t = setTimeout(() => autoNext(videoId, run.cur, "保存超过 4 分钟没回来"), 240_000);
    };
    const failed = (e: Event) => autoNext(videoId, run.cur, String((e as CustomEvent).detail ?? "3D 没打开"));
    window.addEventListener("pd-auto-saving", saving);
    window.addEventListener("pd-auto-fail", failed);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pd-auto-saving", saving);
      window.removeEventListener("pd-auto-fail", failed);
    };
  }, [autoCapture, videoId]);
  // 视频页在后台打开的 3D 页：存好或存失败都告诉视频页，让它接着做下一镜
  const tellParent = (shot: string, error?: string) => {
    if (!autoCapture || autoNext(videoId, shot, error)) return;
    if (window.parent !== window) window.parent.postMessage({ type: "pd-3d-saved", shot, error }, window.location.origin);
  };
  const [reopening, setReopening] = useState(false);
  const [reopenMsg, setReopenMsg] = useState("");
  const [stageSave, setStageSave] = useState(0);
  const [tip, setTip] = useState(false);
  useEffect(() => setTip(!localStorage.getItem("pd-3d-tip")), []);
  const [stageDirty, setStageDirty] = useState(false);
  const [camDirty, setCamDirty] = useState(false);
  useUpdateDraft(`camera:${videoId}:${code}`, camDirty ? camLive : null, (cam) => setBrainCam({ ...cam, n: Date.now() }));
  // 摆位已存、正在截构图：不再算“有改动未保存”，刷新也不拦
  const [leaving, setLeaving] = useState(false);
  const dirty = (stageDirty || camDirty) && !leaving;
  const wasDirty = useRef<string | null>(null);
  useEffect(() => {
    if (dirty) wasDirty.current = code;
    else if (wasDirty.current) {
      localStorage.removeItem(brainDraftKey(videoId, wasDirty.current));
      wasDirty.current = null;
    }
  }, [dirty, code, videoId]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    // 点页面里的链接（返回镜头、左侧导航等）离开时也提醒
    const click = async (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      if (await askConfirm("摆放或机位有改动还没保存，离开会丢掉。确定离开？")) {
        window.removeEventListener("beforeunload", warn);
        window.location.href = a.href;
      }
    };
    window.addEventListener("beforeunload", warn);
    window.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("click", click, true);
    };
  }, [dirty]);
  const onDraft = useCallback((items: SceneItem[] | null) => setDraft(items), []);
  const onDocChange = useCallback((d: { figures: FigureSpec[]; bike?: [number, number]; bikeYaw: number; bikeLift: number; bikePitch: number; bikeRoll: number; bikeGround: number; items: SceneItem[] }) => setLive(d), []);
  const st = stage[code];
  const items = useMemo(() => {
    if (live && st) return { ...sceneItems, [code]: activeItems(live.items, st.scene.theme) };
    return draft ? { ...sceneItems, [code]: draft } : sceneItems;
  }, [draft, live, sceneItems, code, st]);
  const liveLayout = useMemo(() => (live ? { figures: live.figures, bike: live.bike, bikeYaw: live.bikeYaw, bikeLift: live.bikeLift, bikePitch: live.bikePitch, bikeRoll: live.bikeRoll, bikeGround: live.bikeGround } : null), [live]);
  const b = bindings.find((x) => x.code === code);
  const [ops, setOps] = useState(operators);
  const [opMsg, setOpMsg] = useState("");
  const router = useRouter();
  // 连续改几项时按顺序存，免得后发的请求先到、被旧值覆盖
  const opChain = useRef<Promise<unknown>>(Promise.resolve());
  // 拍摄者变了：服务器已清掉旧构图，先在本地放开“保存机位”，不用等页面刷新
  const [recap, setRecap] = useState<Record<string, boolean>>({});
  const shotsView = useMemo(() => shots.map((s) => (recap[s.code] ? { ...s, needsCapture: true } : s)), [shots, recap]);
  const saveOp = (c: string, op: string) => {
    setOps((o) => ({ ...o, [c]: op }));
    setOpMsg("");
    opChain.current = opChain.current.then(() => setShotOperatorAction(videoId, c, op)).then((r) => {
      setOpMsg(r.error ? `⚠ ${r.error}` : r.recapture ? "已保存。3D 构图里的拍摄者变了，点“保存机位”重新保存构图" : "已保存（写进首帧和视频提示词）");
      if (r.recapture) {
        setRecap((x) => ({ ...x, [c]: true }));
        router.refresh();
      }
    });
  };
  const [fv, setFv] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(filmers).map(([k, x]) => [k, x.value])));
  const saveFilmer = (c: string, val: string) => {
    setFv((o) => ({ ...o, [c]: val }));
    setOpMsg("");
    opChain.current = opChain.current.then(() => setShotFilmerAction(videoId, c, val)).then((r) => {
      setOpMsg(r.error ? `⚠ ${r.error}` : "已保存拿手机的人（写进首帧和视频提示词；选姿态时机位高度按他的身高）");
      if (!r.error) router.refresh();
    });
  };
  const operatorBox = (c: string, locked: boolean, api: { layout: SetLayout; setCamH: (h: number) => void }) => (
    <div className="block">
      拍摄者（先选姿态，露什么按机位自动算）<span className="ml-1 text-[11px] text-neutral-500">· 选完马上自动保存（「撤销」撤不回这一项）</span>
      {filmers[c]?.options.length ? (
        <label className="mt-1 flex items-center gap-1">
          谁拿手机：
          <select value={fv[c] ?? ""} disabled={locked} onChange={(e) => saveFilmer(c, e.target.value)} className="rounded border border-white/10 bg-neutral-950 px-1 py-0.5 text-white">
            <option value="">跟视频设定（{filmers[c].dflt}）</option>
            {filmers[c].options.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
            <option value="none">不指定（只写“拍摄的人”）</option>
          </select>
        </label>
      ) : null}
      <div className="mt-1">
        <OperatorPicker value={ops[c] ?? ""} disabled={locked} layout={api.layout} onChange={(v) => saveOp(c, v)} onPose={api.setCamH} scale={filmerScale(filmers[c]?.h)} />
      </div>
      <span className="mt-1 block text-[11px] text-neutral-500">选姿态会把机位高度设成这个姿态的默认值，改完记得保存机位和 3D 构图。拿手机的人最多露一只手，不露脸。{opMsg}</span>
    </div>
  );
  const stageKey = st ? `${code}:${st.scene.id}:${st.scene.v}:${JSON.stringify([st.layout.figures ?? null, st.layout.bike ?? null, st.layout.bikeYaw ?? 0, st.layout.bikeLift ?? 0, st.layout.bikePitch ?? 0, st.layout.bikeRoll ?? 0])}` : code;
  const cur = shotsView.find((s) => s.code === code);
  const lockedMsg = st?.locked ?? cur?.locked;
  const canSave = !lockedMsg && (dirty || Boolean(cur && (!cur.edited || cur.needsCapture)));
  const goShot = async (c: string) => {
    if (c === code) return;
    if (dirty && !await askConfirm("这个镜头的修改还没保存，切换会丢掉。确定切换？")) return;
    setCode(c);
  };
  const nextTodo = shotsView.find((s) => s.code !== code && !s.locked && (!s.edited || s.needsCapture));
  const saveAll = () => (stageDirty ? setStageSave((n) => n + 1) : (setLeaving(true), setCap((n) => n + 1)));
  return (
    <div className="space-y-3">
      <div className="sticky top-11 z-20 space-y-1 rounded-xl bg-neutral-950">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-neutral-950/95 p-2 backdrop-blur">
        {/* 整页跳转：3D 页后台还在存图时，站内跳转会排在后面，点了像没反应 */}
        <a href={`/projects/${projectId}/shorts/${videoId}?shot=${code}`} className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-neutral-200 hover:bg-white/5">
          ← 回到镜头
        </a>
        <div className="flex flex-wrap gap-1">
          {shotsView.map((s) => (
            <button
              key={s.code}
              type="button"
              onClick={() => goShot(s.code)}
              className={`rounded-lg border px-3 py-1 text-sm ${s.code === code ? "border-amber-400/60 bg-amber-400/10 text-amber-200" : "border-white/10 text-neutral-400 hover:bg-white/5"}`}
            >
              {s.label ?? s.code}
              {s.locked ? <span className="ml-1 text-[10px] text-neutral-500">{stage[s.code]?.accepted ? "已采用" : "已确认"}</span> : null}
            </button>
          ))}
        </div>
        <span className="ml-auto text-xs text-neutral-400">{lockedMsg ? "" : leaving ? "已保存，正在更新构图…" : dirty ? "有改动未保存" : canSave ? "这一镜的构图还没保存" : "已保存"}</span>
        <button type="button" disabled={!canSave || leaving} onClick={saveAll} className="rounded-lg bg-amber-400 px-5 py-1.5 text-sm font-medium text-black disabled:opacity-40">
          保存
        </button>
      </div>
      {lockedMsg && st?.accepted ? (
        <p className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
          这一镜的视频已采用，这里只能看。要改：回镜头点「退回返工」，写一句哪里不对。
          <Link href={`/projects/${projectId}/shorts/${videoId}?shot=${code}`} className="rounded border border-amber-400/50 px-2 py-0.5 text-amber-100 hover:bg-amber-400/10">
            回镜头
          </Link>
        </p>
      ) : lockedMsg ? (
        <p className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
          这一镜已确认，只能看。
          <button
            type="button"
            disabled={reopening}
            onClick={async () => {
              if (!(await askConfirm("退回构图后能改人偶、产品和机位；改完要回镜头重新点「确认构图」才能出首帧。确定退回并编辑？"))) return;
              setReopening(true);
              const r = await shotStageAction(videoId, code, "reopen_comp");
              setReopening(false);
              if (r.error) setReopenMsg(`⚠ ${r.error}`);
              // 整页重开：只刷数据时 3D 编辑器还停在“已确认，只能看”
              else window.location.reload();
            }}
            className="rounded border border-amber-400/50 px-2 py-0.5 text-amber-100 disabled:opacity-40"
          >
            {reopening ? "退回中…" : "退回构图并编辑"}
          </button>
          {reopenMsg ? <span className="text-rose-300">{reopenMsg}</span> : null}
        </p>
      ) : null}
      </div>
      {!lockedMsg && tip ? (
        <p className="flex items-center gap-3 rounded-lg border border-sky-400/30 bg-sky-400/5 px-3 py-2 text-sm text-sky-100">
          <span>左边选人、车或相机 → 在画面里拖（W 移动 · E 旋转 · F 对准 · C 相机视角）→ 右边改属性 → 右上角「保存」</span>
          <button type="button" onClick={() => (localStorage.setItem("pd-3d-tip", "1"), setTip(false))} className="ml-auto text-xs text-neutral-400 hover:text-white">
            知道了
          </button>
        </p>
      ) : null}
      {autoTip ? <p className="rounded-lg border border-sky-400/40 bg-sky-400/10 px-3 py-2 text-sm text-sky-100">{autoTip}</p> : null}
      {!autoTip && !lockedMsg && cur ? (
        canSave ? (
          <p className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm text-amber-100">
            下一步：看一眼画面里的人、车和机位{!cur.edited && st?.layout.figures?.length ? "（已按分镜文字自动摆好）" : ""}，不对就拖一下，然后点右上角「保存」。
          </p>
        ) : (
          <p className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-400/30 bg-emerald-400/5 px-3 py-2 text-sm text-emerald-100">
            {cur.label ?? ""} 已保存。下一步：
            {nextTodo ? (
              <button type="button" onClick={() => goShot(nextTodo.code)} className="rounded border border-emerald-400/50 px-2 py-0.5 hover:bg-emerald-400/10">
                摆 {nextTodo.label ?? nextTodo.code}
              </button>
            ) : null}
            <Link href={`/projects/${projectId}/shorts/${videoId}?shot=${code}`} className="rounded border border-emerald-400/50 px-2 py-0.5 hover:bg-emerald-400/10">
              {nextTodo ? "或" : ""}回镜头点「确认构图」
            </Link>
          </p>
        )
      ) : null}
      {b && st?.sceneWarn ? (
        <p className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm text-amber-100">
          ⚠ {st.sceneWarn}
          <button type="button" onClick={() => setSceneOpen(true)} className="rounded border border-amber-400/50 px-2 py-0.5 text-amber-100">
            换场地
          </button>
          <span className="text-xs text-amber-200/70">或者回镜头把文字改成和场地一致</span>
        </p>
      ) : null}
      {b && st ? (
        <details open={sceneOpen} onToggle={(e) => setSceneOpen((e.currentTarget as HTMLDetailsElement).open)} className="rounded-xl border border-white/10 bg-neutral-900/60">
          <summary className="cursor-pointer select-none px-3 py-2 text-sm text-neutral-300">
            场地：{st.scene.name} v{st.scene.v} · 节日：{st.scene.themeLabel} · 家庭 {b.family} <span className="ml-1 text-amber-300">更改</span>
          </summary>
          <SceneEditor projectId={projectId} videoId={videoId} shot={b} scenes={scenes} onDraft={onDraft} dirty={stageDirty} />
        </details>
      ) : null}
      <button type="button" onClick={() => setManual((m) => !m)} className="rounded border border-white/15 px-2 py-1 text-xs text-neutral-300 hover:bg-white/10">
        {manual ? "收起手动工具" : "手动调整：场景列表、拖动工具"}
      </button>
      <div className={`grid gap-3 @xl/main:grid-cols-[minmax(0,1fr)_15rem] ${manual ? "@4xl/main:grid-cols-[10.625rem_minmax(0,1fr)_18.75rem] @6xl/main:grid-cols-[12.5rem_minmax(0,1fr)_21.25rem]" : "@4xl/main:grid-cols-[minmax(0,1fr)_18.75rem] @6xl/main:grid-cols-[minmax(0,1fr)_21.25rem]"}`}>
        <aside ref={setListSlot} aria-label="场景列表" className={`${manual ? "" : "hidden"} self-start @xl/main:order-3 @xl/main:col-start-2 @4xl/main:order-none @4xl/main:col-start-auto rounded-xl border border-white/10 bg-neutral-900/60 p-2 @4xl/main:sticky ${lockedMsg ? "@4xl/main:top-40" : "@4xl/main:top-28"}`} />
        <section className="@container min-w-0 space-y-3 @xl/main:row-span-2 @4xl/main:row-span-1">
          {st ? (
            <StageEditor
              key={stageKey}
              compact
              saveSignal={stageSave}
              videoId={videoId}
              shotCode={code}
              shotLabel={b?.label ?? ""}
              shots={[]}
              locked={st.locked}
              layout={st.layout}
              scene={st.scene}
              items={st.items}
              members={st.members}
              brainReady={st.brainReady}
              productLen={st.productLen}
              noProduct={st.noProduct}
              fresh={st.fresh}
              auto={st.auto}
              closeUp={st.closeUp}
              backCam={st.backCam}
              glbUrl={glbUrl}
              modelId={modelId}
              rig={rig}
              initialSel={initialSel}
              backHref={`/projects/${projectId}/shorts/${videoId}/set?shot=${code}`}
              onDocChange={onDocChange}
              onSaved={() => (setLeaving(true), setCap((n) => n + 1))}
              onDirty={setStageDirty}
              listSlot={listSlot}
              propsSlot={propsSlot}
              cameraSelected={camSel}
              onCamera={setCamSel}
              shotCamLive={camLive}
              onBrainCam={(c) => setBrainCam({ ...c, n: Date.now() })}
            />
          ) : null}
          {code ? <ShotSyncBox videoId={videoId} shotId={code} label={b?.label ?? ""} figIds={(st?.layout.figures ?? []).map((f) => f.id)} layout={st?.layout} saved={Boolean(cur?.edited && !st?.auto)} live={live} cam={camLive} members={st?.members} rig={rig} filmerId={fv[code] === "none" ? undefined : fv[code] || filmers[code]?.video || undefined} locked={Boolean(lockedMsg)} theme={st?.scene.theme} /> : null}
          <Set3D
            controlsSlot={camSlot}
            compact
            placeholderProduct={placeholderProduct}
            activeCode={code}
            projectId={projectId}
            episode={0}
            shots={shotsView}
            mapProps={[]}
            sceneItems={items}
            glbUrl={glbUrl}
            rig={rig}
            initialCode={code}
            codePrefix="#"
            onShotChange={(c) => (setCode(c), setDraft(null), setLive(null), setCamLive(null), setBrainCam(null), setStageDirty(false), setLeaving(false), window.history.replaceState(window.history.state, "", `?shot=${c}`))}
            onSave={async (c, layout) => {
              const r = await saveShortLayoutAction(videoId, c, layout);
              if (r.error) tellParent(c, r.error);
              return r;
            }}
            onCapture={async (c, png) => {
              const r = await saveShortCompAction(videoId, c, png);
              if (r.error) {
                tellParent(c, r.error);
                setLeaving(false);
              }
              // 构图存好后 3D 页还要再存同角度产品参考图：等它存完再跳走 / 通知视频页，不然出首帧时少一张参考图
              if (!r.error && autoCapture) {
                const go = () => {
                  // 开头两段：先存好切镜后的第二段，再回到第一段（有人、有动作的那段）存好并停在那里
                  if (nextCode && c === initialCode) window.location.href = `?shot=${nextCode}&capture=1`;
                  // 视频页在后台打开的 3D 页：存完告诉视频页
                  else tellParent(c);
                };
                afterCapture.current = go;
                // 正常是存完同角度产品图再走；45 秒还没回来才兜底接着走（截图慢时别提前关掉 3D 页）
                setTimeout(() => {
                  if (afterCapture.current !== go) return;
                  afterCapture.current = null;
                  go();
                }, 45000);
              }
              return r;
            }}
            onCaptureProduct={async (c, png) => {
              // png 为空 = 3D 页没截到产品图：一键摆好时记成这一镜的问题
              const r = png ? await saveShortAngleAction(videoId, c, png) : { error: "同角度产品图没截到" };
              if (r.error) tellParent(c, `同角度产品图没存上（${r.error}）`);
              const go = afterCapture.current;
              afterCapture.current = null;
              go?.();
              // 自己点保存的：构图和产品图都存好了，整页重开显示「已保存」
              if (!autoCapture) window.location.reload();
              return r;
            }}
            moveExtra={operatorBox}
            operators={ops}
            autoCapture={autoCapture && cap === 0}
            live={liveLayout}
            captureSignal={cap}
            onDirty={setCamDirty}
            onCam={setCamLive}
            camSet={brainCam}
            otherDirty={stageDirty}
          />
          {cur ? (
            <details className="rounded-xl border border-white/10 bg-neutral-900/60 px-3 py-2 text-xs text-neutral-400">
              <summary className="cursor-pointer select-none">镜头描述</summary>
              <p className="mt-2 leading-relaxed text-neutral-300">{cur.title}</p>
            </details>
          ) : null}
        </section>
        <aside aria-label="属性" className={`min-w-0 self-start @xl/main:order-2 @4xl/main:order-none @4xl/main:sticky ${lockedMsg ? "@4xl/main:top-40" : "@4xl/main:top-28"}`}>
          <div ref={setPropsSlot} className={camSel ? "hidden" : ""} />
          <div ref={setCamSlot} className={camSel ? "" : "hidden"} />
        </aside>
      </div>
    </div>
  );
}
