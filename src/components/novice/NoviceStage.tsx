"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import { Set3D, type SetShot } from "@/components/production/Set3D";
import { saveShortAngleAction, saveShortCompAction, saveShortLayoutAction, shotStageAction } from "@/app/short-actions";
import { noviceHref } from "@/lib/novice-flow";
import { noviceError } from "@/lib/novice-error";

type SetProps = Pick<ComponentProps<typeof Set3D>, "sceneItems" | "glbUrl" | "productSize" | "productLengthCm" | "productLen" | "productWidth" | "productHeight" | "rig">;

export function NoviceStage({ projectId, videoId, shot, shots, ...props }: SetProps & { projectId: string; videoId: string; shot: SetShot; shots: { code: string; label: string }[] }) {
  const router = useRouter();
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reopen = async () => {
    setBusy(true);
    try {
      const response = await shotStageAction(videoId, shot.code, "reopen_comp", "");
      if (response.error) throw new Error(response.error);
      router.refresh();
    } catch (e) { setError(noviceError(e, "请重新打开这一镜再试。")); }
    finally { setBusy(false); }
  };
  return <section className="nv-stage space-y-3">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div><h1>三维摆位和运镜</h1><p className="nv-sub">先摆好产品和人物，再看看摄影机会拍到什么。</p></div>
      <label className="nv-sub">镜头 <select value={shot.code} disabled={dirty} onChange={(e) => router.push(noviceHref(projectId, videoId, 2, e.target.value))}>
        {shots.map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}
      </select></label>
    </div>
    {shot.locked && !shot.accepted ? <button type="button" disabled={busy} onClick={() => void reopen()}>退回构图并编辑</button> : null}
    {error ? <p role="alert" className="nv-error">{error}</p> : null}
    <Set3D key={`${shot.code}:${shot.locked ?? ""}`} {...props} novice projectId={projectId} episode={0} shots={[shot]} mapProps={[]} initialCode={shot.code}
      onSave={(code, layout) => saveShortLayoutAction(videoId, code, layout)}
      onCapture={(code, png) => saveShortCompAction(videoId, code, png)}
      onCaptureProduct={(code, png) => saveShortAngleAction(videoId, code, png)}
      onDirty={setDirty} onCaptureFinished={(_, err) => err ? setError(noviceError(err, "检查画面后重新保存。")) : router.refresh()} />
    <div className="flex items-center justify-end gap-3">
      {dirty ? <span className="nv-sub">保存构图后再继续。</span> : <Link className="nv-button" href={noviceHref(projectId, videoId, 3, shot.code)}>下一步，看成片 →</Link>}
    </div>
  </section>;
}
