"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import { Set3D, type SetShot } from "@/components/production/Set3D";
import { saveShortAngleAction, saveShortCompAction, saveShortLayoutAction, shotStageAction } from "@/app/short-actions";
import { noviceHref } from "@/lib/novice-flow";
import { noviceError } from "@/lib/novice-error";
import { askConfirm } from "@/components/ConfirmHost";

type SetProps = Pick<ComponentProps<typeof Set3D>, "sceneItems" | "glbUrl" | "productSize" | "productLengthCm" | "productLen" | "productWidth" | "productHeight" | "rig" | "noviceKeepGround" | "rideKind">;

export function NoviceStage({ projectId, videoId, shot, shots, selected, ...props }: SetProps & {
  projectId: string; videoId: string; shot?: SetShot; selected: string; shots: { code: string; label: string; status: string }[];
}) {
  const router = useRouter();
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = async (step: 2 | 3, code: string) => {
    if (dirty && !await askConfirm("这一镜还有没保存的调整。要保留调整，请先点「保存这一镜」。", "放弃调整并离开")) return;
    router.push(noviceHref(projectId, videoId, step, code));
  };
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
    {shot ? <Set3D key={`${shot.code}:${shot.locked ?? ""}`} {...props} novice projectId={projectId} episode={0} shots={[shot]} mapProps={[]} initialCode={shot.code}
      onSave={(code, layout) => saveShortLayoutAction(videoId, code, layout)}
      onCapture={(code, png) => saveShortCompAction(videoId, code, png)}
      onCaptureProduct={(code, png) => saveShortAngleAction(videoId, code, png)}
      onDirty={setDirty} onCaptureFinished={(_, err) => {
        setError(err ? noviceError(err, "检查画面后重新保存。") : "");
        if (!err) router.refresh();
      }} /> : <p className="nv-card">这一镜是在车内自拍，不用三维摆位，可以直接到第 3 步。</p>}
    <div className="flex items-center justify-end gap-3">
      {dirty || shot?.needsCapture && !shot.locked ? <span className="nv-sub">确认画面后点「保存这一镜」。</span> :
        <button type="button" className="nv-button" onClick={() => {
          const next = shots.slice(shots.findIndex((s) => s.code === selected) + 1).find((s) => s.status === "已自动摆好" || s.status === "待保存");
          void go(next ? 2 : 3, next?.code ?? selected);
        }}>{shots.slice(shots.findIndex((s) => s.code === selected) + 1).some((s) => s.status === "已自动摆好" || s.status === "待保存") ? "查看下一镜 →" : "下一步，看成片 →"}</button>}
    </div>
  </section>;
}
