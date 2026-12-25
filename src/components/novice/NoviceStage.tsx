"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import { Set3D, type SetShot } from "@/components/production/Set3D";
import { noviceShotDraftAction, promptPreviewAction, saveShortAngleAction, saveShortCompAction, shotStageAction } from "@/app/short-actions";
import { NOVICE_ANGLES, NOVICE_SHOT_SIZES, noviceCameraOf, noviceCameraText } from "@/lib/novice-draft";
import { MOVES } from "@/lib/shorts-set";
import type { ShortShot } from "@/lib/shorts";
import type { SetLayout } from "@/lib/production-repo";
import type { SceneItem } from "@/lib/shorts-scenes";
import { noviceHref } from "@/lib/novice-flow";
import { noviceError } from "@/lib/novice-error";
import { askConfirm } from "@/components/ConfirmHost";
import { noviceHandAdjusted, noviceMissingContact, noviceWantsGrip, repairNoviceGrip } from "@/lib/novice-contact";
import { HOLD_OPTIONS, requestedHold } from "@/lib/novice-holds";
import { stagedCastSummary } from "@/lib/shorts-blocking";

type SetProps = Pick<ComponentProps<typeof Set3D>, "sceneItems" | "glbUrl" | "productSize" | "productLengthCm" | "productLen" | "productWidth" | "productHeight" | "rig" | "noviceKeepGround" | "rideKind">;

const actions = ["按故事摆位", "站在产品旁看产品", "蹲在产品旁看产品", "坐在地上看产品", "双手扶住车把", "蹲下扶住车座", "推车向前", "骑车经过镜头", "把车递给对方"];

export function NoviceStage({ projectId, videoId, shot, shots, story, people, selected, legacyContact, ...props }: SetProps & {
  projectId: string; videoId: string; shot?: SetShot; selected: string; shots: { code: string; label: string; status: string }[];
  story: ShortShot; people: { id: string; name: string }[];
  legacyContact?: "auto" | "manual" | "posture";
}) {
  const router = useRouter();
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const restaging = useRef(false);
  const [error, setError] = useState("");
  const [description, setDescription] = useState(story.description);
  const [camera, setCamera] = useState(() => noviceCameraOf(story.camera));
  const [cast, setCast] = useState(story.noviceCast);
  const [prompt, setPrompt] = useState(story.novicePrompt);
  const [preview, setPreview] = useState<{ frame: string; video: string }>();
  const [promptOpen, setPromptOpen] = useState(false);
  const [layout, setLayout] = useState(shot?.edited ?? shot?.original);
  const [fresh, setFresh] = useState<{ revision: number; layout: SetLayout; items: SceneItem[] }>();
  const [storyDirty, setStoryDirty] = useState(false);
  const [contactRepaired, setContactRepaired] = useState(false);
  const input = { description, cast, camera: noviceCameraText(camera), prompt, layout };
  const [applied, setApplied] = useState({ description, cast, camera: input.camera });
  const needsStage = description !== applied.description || cast !== applied.cast || input.camera !== applied.camera;
  const onLayoutChange = useCallback((next: SetLayout) => {
    setLayout(next);
    if (!next.move?.kind) return;
    const move = next.move.kind;
    setCamera((current) => current.move === move ? current : { ...current, move });
    setApplied((current) => {
      const normalized = noviceCameraOf(current.camera);
      return normalized.move === move ? current : { ...current, camera: noviceCameraText({ ...normalized, move }) };
    });
  }, []);
  useEffect(() => {
    if (!promptOpen || needsStage || !shot) return;
    let active = true;
    const timer = setTimeout(async () => {
      const result = shot.locked ? await promptPreviewAction(videoId, selected)
        : await noviceShotDraftAction(videoId, selected, { description, camera: applied.camera, cast, prompt, layout });
      if (active) {
        if (result.result) setPreview(result.result);
        else setError(result.error ?? "无法更新提示词。");
      }
    }, 220);
    return () => { active = false; clearTimeout(timer); };
  }, [promptOpen, needsStage, shot, videoId, selected, description, applied.camera, cast, prompt, layout]);
  const restage = useCallback(async () => {
    if (restaging.current || !description.trim()) return;
    restaging.current = true;
    setBusy(true);
    setError("");
    try {
      if ((dirty || noviceHandAdjusted(layout)) &&
        !await askConfirm("按新故事重新摆位会替换这一镜手动调整的人物、产品和相机位置。继续吗？", "重新摆位")) {
        setDescription(applied.description);
        setCast(applied.cast);
        setCamera(noviceCameraOf(applied.camera));
        return;
      }
      const response = await noviceShotDraftAction(videoId, selected, { description, cast, camera: noviceCameraText(camera), prompt }, false, true);
      if (!response.result?.layout) throw new Error(response.error ?? "这一镜无法自动摆位。");
      const { layout: nextLayout, items } = response.result;
      setLayout(nextLayout);
      setFresh((current) => ({ revision: (current?.revision ?? 0) + 1, layout: nextLayout, items }));
      setPreview(response.result);
      setApplied({ description, cast, camera: noviceCameraText(camera) });
      setDirty(false);
      setStoryDirty(true);
      setContactRepaired(true);
    } catch (e) { setError(noviceError(e, "请检查画面描述。")); }
    finally { restaging.current = false; setBusy(false); }
  }, [description, dirty, layout, applied, cast, camera, prompt, videoId, selected]);
  useEffect(() => {
    if (!needsStage || !shot || shot.locked || !description.trim()) return;
    const timer = setTimeout(() => void restage(), 450);
    return () => clearTimeout(timer);
  }, [needsStage, shot, description, restage]);
  const repairContact = () => {
    const { rig, productLen, productHeight, productWidth } = props;
    if (!layout || !rig || !productLen || !productHeight || !productWidth) return;
    const repaired = repairNoviceGrip(layout, rig, [productLen, productHeight, productWidth]);
    if (noviceMissingContact(repaired, rig)) {
      setError("保留现在的机位时没能摆好扶车动作。请先手动调整人物的位置。");
      return;
    }
    setError("");
    setLayout(repaired);
    setFresh((current) => ({ revision: (current?.revision ?? 0) + 1, layout: repaired, items: current?.items ?? props.sceneItems?.[selected] ?? [] }));
    setContactRepaired(true);
    setStoryDirty(true);
  };
  const go = async (step: 2 | 3, code: string) => {
    if ((dirty || storyDirty || needsStage) && !await askConfirm("这一镜还有没保存的调整。要保留调整，请先点「保存这一镜」。", "放弃调整并离开")) return;
    router.push(noviceHref(projectId, videoId, step, code));
  };
  const activeCast = cast ?? layout?.figures?.flatMap((f) => f.memberId ? [{ id: f.memberId, action: "" }] : []) ?? [];
  const castSummary = stagedCastSummary(layout, (id) => people.find((person) => person.id === id)?.name, props.rig);
  const stagedShot = shot ? { ...shot, needsCapture: shot.needsCapture || storyDirty,
    ...(fresh ? { edited: fresh.layout, original: fresh.layout, noviceAuto: fresh.layout } : {}) } : undefined;
  const unsupported = description.split(/[。！？；]/).filter((phrase) => /递给|交给|接过|牵手|跳|拥抱|跑|举起|抛|翻滚|绕过|转弯/.test(phrase));
  for (const person of activeCast) if (/递给/.test(person.action) && !unsupported.includes(person.action)) unsupported.push(person.action);
  const reopen = async () => {
    if (!shot || !await askConfirm("退回后需要重新确认构图，已有视频和导出不删除。要继续吗？", "退回构图")) return;
    setError("");
    setBusy(true);
    try {
      const response = await shotStageAction(videoId, shot.code, "reopen_comp", "");
      if (response.error) throw new Error(response.error);
      router.refresh();
    } catch (e) { setError(noviceError(e, "请重新打开这一镜再试。")); }
    finally { setBusy(false); }
  };
  return <section className="nv-stage space-y-3">
    <h1>三维摆位和运镜</h1>
    <p className="nv-sub">已按故事摆好人物、产品和相机。逐镜查看，满意就保存构图，也可以直接拖动调整。</p>
    <nav aria-label="选择镜头" className="flex gap-2 overflow-x-auto pb-2">
      {shots.map((s) => <button key={s.code} type="button" className="nv-button nv-shot" aria-current={s.code === selected ? "true" : undefined}
        disabled={busy} onClick={() => { if (s.code !== selected) void go(2, s.code); }}>
        <strong>{s.label}</strong><span>{s.status}</span>
      </button>)}
    </nav>
    {shot?.locked && !shot.accepted ? <div className="nv-row"><span>这一镜已确认构图，要改位置请先退回。</span>
      <button type="button" className="nv-primary" disabled={busy} onClick={() => void reopen()}>退回构图并编辑</button></div> : null}
    {shot?.accepted ? <div className="nv-row"><span>这一镜已采用。要改成片，请先在专家工作台退回返工，再回来调整。</span>
      <Link className="nv-button" href={`/projects/${projectId}/shorts/${videoId}?shot=${selected}`}>去专家工作台返工</Link></div> : null}
    {error ? <p role="alert" className="nv-error">{error}</p> : null}
    {!contactRepaired && legacyContact === "manual" && !shot?.locked ? <button type="button" className="nv-button" disabled={busy || needsStage} onClick={repairContact}>这一镜人没扶到车，点此修正</button> : null}
    {legacyContact === "auto" ? <p className="nv-sub">旧摆位里人物的手没有碰到车，已重新摆好。请保存这一镜以更新构图。</p> : null}
    {legacyContact === "posture" ? <p className="nv-sub">已把旧扶车姿势换成更自然的站姿。请保存这一镜以更新构图。</p> : null}
    {shot ? <details open className="nv-card"><summary>这一镜的故事与人物</summary>
      <fieldset disabled={Boolean(shot.locked) || busy} className="space-y-2">
        <label className="grid">要拍的画面<textarea rows={3} maxLength={1200} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <div className="nv-row flex-wrap">
          <label>镜头 <select value={camera.size} onChange={(e) => setCamera({ ...camera, size: e.target.value as typeof camera.size })}>{NOVICE_SHOT_SIZES.map((v) => <option key={v}>{v}</option>)}</select></label>
          <label>运镜 <select value={camera.move} onChange={(e) => setCamera({ ...camera, move: e.target.value as typeof camera.move })}>{MOVES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
          <label>拍摄角度 <select value={camera.angle} onChange={(e) => setCamera({ ...camera, angle: e.target.value as typeof camera.angle })}>{NOVICE_ANGLES.map((v) => <option key={v}>{v}</option>)}</select></label>
        </div>
        <div className="flex flex-wrap gap-3" aria-label="出镜人物">
          {people.map(({ id, name }) => {
            const entry = activeCast.find((f) => f.id === id);
            const figure = layout?.figures?.find((f) => f.memberId === id);
            const hold = figure?.bikeHold ? HOLD_OPTIONS[figure.bikeHold] : undefined;
            const wanted = figure && noviceWantsGrip(figure) ? requestedHold(entry?.action || figure.action || "") ?? "front" : undefined;
            const balanced = !wanted || wanted === figure?.bikeHold;
            return <div key={id} className="nv-row">
              <label><input type="checkbox" checked={Boolean(entry)} onChange={(e) => setCast(e.target.checked ? [...activeCast, { id, action: "" }] : activeCast.filter((f) => f.id !== id))} /> {name}</label>
              {entry ? <div><select aria-label={`${name}的动作`} value={entry.action} onChange={(e) => setCast(activeCast.map((f) => f.id === id ? { ...f, action: e.target.value } : f))}>
                {actions.map((a, i) => <option key={a} value={i ? a : ""}>{a}</option>)}
                {props.rideKind !== "other" && Object.values(HOLD_OPTIONS).map(({ label, hint }) => <option key={label} value={label}>{label} · {hint}</option>)}
              </select>
              {!needsStage && hold ? <p className="nv-sub" data-hold-variant={figure?.bikeHold}>{balanced ? "当前摆法：" : "原姿势够不到或站不稳，已改为："}{hold.label}。{hold.hint}。</p> :
                !needsStage && props.rideKind !== "other" && layout?.bike && figure && noviceWantsGrip(figure) && !figure.custom ?
                  <p className="nv-sub">这个身高和车的尺寸没有合适的扶车姿势，先让人物站在车旁。</p> : null}
              </div> : null}
            </div>;
          })}
          {!activeCast.length ? <p className="nv-sub">没有出镜人物，只拍产品。</p> : null}
        </div>
        {cast !== undefined ? <button type="button" className="nv-button" onClick={() => setCast(undefined)}>按故事选择人物</button> : null}
        {needsStage ? <p className="nv-sub" role="status">{busy ? "正在同步故事和摆位…" : "故事和摆位将自动同步。"}</p> : null}
      </fieldset>
      {unsupported.length ? <p className="nv-sub">3D 只摆起始位置，暂不能完整预演：{unsupported.map((t) => `「${t.trim()}」`).join("、")}</p> : null}
    </details> : null}
    {stagedShot ? <Set3D key={`${stagedShot.code}:${stagedShot.locked ?? ""}:${fresh?.revision ?? 0}`} {...props}
      sceneItems={fresh ? { ...props.sceneItems, [selected]: fresh.items } : props.sceneItems}
      novice projectId={projectId} episode={0} shots={[stagedShot]} mapProps={[]} initialCode={stagedShot.code}
      onLayoutChange={onLayoutChange}
      onSave={async (code, layout) => {
        if (needsStage) return { error: "请等故事和摆位同步后再保存。" };
        const result = await noviceShotDraftAction(videoId, code, { ...input, layout: layout ?? undefined }, true);
        if (result.result) { setStoryDirty(false); setPreview(result.result); }
        return { error: result.error };
      }}
      onCapture={(code, png) => saveShortCompAction(videoId, code, png)}
      onCaptureProduct={(code, png) => saveShortAngleAction(videoId, code, png)}
      onDirty={setDirty} onCaptureFinished={(_, err) => {
        setError(err ? noviceError(err, "检查画面后重新保存。") : "");
        if (!err) router.refresh();
      }} /> : <p className="nv-card">这一镜是在车内自拍，不用三维摆位，可以直接到第 3 步。</p>}
    {shot ? <details className="nv-card" onToggle={(e) => setPromptOpen(e.currentTarget.open)}>
      <summary>查看最终生成提示词</summary>
      <p className="nv-sub">{needsStage ? "正在同步新故事、摆位和提示词。" : "没有手动修改时，提示词自动跟随故事、人物、机位和动作。"}</p>
      <p className="nv-sub" aria-live="polite" data-cast-summary>{needsStage ? "正在同步人物…" : `已同步人物：${castSummary || "无（只拍产品）"}`}{prompt?.frame || prompt?.video ? "（仅自动提示词随摆位更新）" : ""}</p>
      {preview ? (["frame", "video"] as const).map((kind) => <div key={kind} className="grid gap-2">
        <label className="grid">{kind === "frame" ? "第一张画面" : "视频"} · {prompt?.[kind] ? "手动修改，不随摆位变化" : "自动同步"}
          <textarea aria-label={kind === "frame" ? "第一张画面提示词" : "视频提示词"} rows={7} maxLength={16000}
            readOnly={Boolean(shot.locked)} value={prompt?.[kind] || preview[kind]} onChange={(e) => { setPrompt({ ...prompt, [kind]: e.target.value || undefined }); setStoryDirty(true); }} />
        </label>
        {prompt?.[kind] && !shot.locked ? <button type="button" className="nv-button" onClick={() => { setPrompt({ ...prompt, [kind]: undefined }); setStoryDirty(true); }}>恢复自动提示词</button> : null}
      </div>) : <p className="nv-sub">正在准备提示词…</p>}
    </details> : null}
    <div className="flex items-center justify-end gap-3">
      {dirty || needsStage || storyDirty || shot?.needsCapture && !shot.locked ? <span className="nv-sub">确认画面后点「保存这一镜」。</span> :
        <button type="button" className="nv-button" onClick={() => {
          const next = shots.slice(shots.findIndex((s) => s.code === selected) + 1).find((s) => s.status === "已自动摆好" || s.status === "待保存");
          void go(next ? 2 : 3, next?.code ?? selected);
        }}>{shots.slice(shots.findIndex((s) => s.code === selected) + 1).some((s) => s.status === "已自动摆好" || s.status === "待保存") ? "查看下一镜 →" : "下一步，看成片 →"}</button>}
    </div>
  </section>;
}
