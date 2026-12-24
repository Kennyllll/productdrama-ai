"use client";

import Link from "next/link";
import { useState } from "react";
import { RecoverableImage } from "@/components/RecoverableImage";
import { quoteJobAction, renderShortAction, runJobAction, shotStageAction, studioStateAction, type StageAction, type StudioState } from "@/app/short-actions";
import { frameModelOf, shotHasPeople, type Quote, type ShortShot, type ShortVideo } from "@/lib/shorts";
import { noviceHref } from "@/lib/novice-flow";
import { noviceBeat } from "@/lib/novice-draft";
import { noviceError } from "@/lib/novice-error";
import { useRunPoll } from "@/lib/use-run-poll";
import { useUpdateDraft } from "@/lib/use-update-draft";

type JobRequest = { shot: string; kind: "frame" | "video"; seconds: number; reason: string; reference: boolean };
const money = (usd: number) => `$${usd.toFixed(3)}`;
const activeStages: Record<ShortShot["stage"], string> = {
  draft: "待确认三维构图", comp_ok: "等生成第一张画面", frame_ready: "待检查第一张画面",
  frame_ok: "等生成视频", video_ready: "待检查视频", accepted: "已采用",
};

export function NoviceResults({ video, initialShot, finalUrl, arkReady, hfReady, falReady, running }: {
  video: ShortVideo; initialShot?: string; finalUrl: string | null; arkReady: boolean; hfReady: boolean; falReady: boolean; running: StudioState["running"];
}) {
  const [live, setLive] = useState<StudioState | null>(null);
  const [final, setFinal] = useState(finalUrl);
  const [shotId, setShotId] = useState(initialShot ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [reason, setReason] = useState("");
  const [reference, setReference] = useState(true);
  const [approval, setApproval] = useState<{ request: JobRequest; quote: Quote } | null>(null);
  const [ack, setAck] = useState(false);
  const v = live?.video ?? video;
  const s = v.shots.find((shot) => shot.id === shotId) ?? v.shots.find((shot) => shot.stage !== "accepted") ?? v.shots[0];
  const pending = live?.running ?? running;
  const run = s && pending[s.id];
  useUpdateDraft(`novice-generation:${v.id}`, reason || null, setReason, true);
  useRunPoll(v.id, Object.values(pending).some((r) => !r.error), () => void studioStateAction(v.id).then((r) => { if (r) setLive(r); }));
  const perform = async (work: () => Promise<void>) => {
    setMessage("");
    setBusy(true);
    try { await work(); } catch (e) { setMessage(noviceError(e, "请检查当前镜头，再试一次。")); }
    finally { setBusy(false); }
  };
  const stage = (action: StageAction) => void perform(async () => {
    const r = await shotStageAction(v.id, s.id, action, "");
    if (!r.result) throw new Error(r.error);
    setLive(r.result);
  });
  const requestQuote = (kind: JobRequest["kind"]) => void perform(async () => {
    setApproval(null);
    setAck(false);
    const request = { shot: s.id, kind, seconds: kind === "video" ? s.genSeconds : 0, reference: kind === "video" && reference, reason: reason.trim() };
    const r = await quoteJobAction(v.id, request.shot, request.kind, request.seconds, request.reason, false, "", request.reference);
    if (!r.result) throw new Error(r.error);
    setApproval({ request, quote: r.result });
  });
  const expert = `/projects/${v.projectId}/shorts/${v.id}`;
  const output = s?.videoJobId ? `/api/shorts/${s.videoJobId}` : null;
  const frame = s?.frameJobId ? `/api/shorts/${s.frameJobId}` : null;
  const kind = s?.stage === "comp_ok" ? "frame" : s?.stage === "frame_ok" ? "video" : null;
  const check = s?.stage === "video_ready" ? s.videoCheck : s?.stage === "frame_ready" ? s.frameCheck : null;
  const settled = v.shots.length > 0 && v.shots.every((shot) => shot.stage === "accepted");
  const noProvider = approval?.request.kind === "frame"
    ? frameModelOf(s).id === "sunburst" ? !hfReady : !falReady
    : approval?.request.reference || (s && shotHasPeople(s)) ? !hfReady : !arkReady;
  return <section className="nv-results space-y-4">
    <div><h1>看成片下载</h1><p className="nv-sub">{v.title} · 可先确认报价，再决定是否生成。</p></div>
    <div className="nv-result">
      <article className="nv-card space-y-3">
        <h2>成片预览</h2>
        {final || output ? <video key={final || output} src={final || output || ""} controls playsInline preload="metadata" /> :
          frame ? <RecoverableImage src={frame} alt="这一镜的第一张画面" /> :
          <div className="grid min-h-56 place-items-center rounded-lg bg-slate-50 nv-sub">生成后，会在这里显示画面和视频。</div>}
        {final || output ? <a className="nv-button inline-block" href={final || output || ""} download>{final ? "下载成片" : "下载这一镜"}</a> : null}
        {settled && !final ? <button className="nv-primary" type="button" disabled={busy} onClick={() => void perform(async () => {
          const r = await renderShortAction(v.id);
          if (!r.result) throw new Error(r.error);
          setLive(r.result);
          setFinal(`/api/shorts/${v.id}?final=1&t=${Date.now()}`);
        })}>导出成片（免费）</button> : null}
      </article>
      <article className="nv-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2>检查与生成</h2>
          {v.shots.length ? <label className="nv-sub">镜头 <select value={s.id} disabled={busy} onChange={(e) => { setShotId(e.target.value); setApproval(null); setMessage(""); }}>
            {v.shots.map((shot, i) => <option value={shot.id} key={shot.id}>{i + 1} · {noviceBeat(shot.beat)}</option>)}
          </select></label> : null}
        </div>
        {!s ? <p className="nv-sub">还没有镜头。请先到第 1 步创建有镜头的新短片，或在专家模式编辑这条短片。</p> : <>
          <p className="nv-sub">{noviceBeat(s.beat)} · {run && !run.error ? "正在生成，请稍候" : activeStages[s.stage]}</p>
          {run?.error ? <p className="nv-error" role="alert">{noviceError(run.error)}</p> : null}
          {s.stage === "draft" ? s.compFile || s.hook?.scene === "car"
            ? <button type="button" className="nv-primary" disabled={busy} onClick={() => stage("confirm_comp")}>确认三维构图</button>
            : <Link className="nv-button inline-block" href={noviceHref(v.projectId, v.id, 2, s.id)}>先保存三维构图</Link> : null}
          {check ? <p className={check.pass ? "nv-sub" : "nv-error"}>{check.pass ? "自动检查通过，请再看一眼画面。" : check.issues.join("；") || "自动检查未完成，请检查画面。"}</p> : null}
          {s.stage === "frame_ready" ? <>
            {final && frame ? <RecoverableImage src={frame} alt="待检查的第一张画面" /> : null}
            <button type="button" disabled={busy || Boolean(check && !check.pass && !check.failed)} onClick={() => stage("frame_ok")}>采用这张画面</button>
            <button type="button" disabled={busy} onClick={() => stage("frame_reject")}>退回这张画面</button>
          </> : null}
          {s.stage === "video_ready" ? <>
            {final && output ? <video src={output} controls playsInline preload="metadata" /> : null}
            <button type="button" disabled={busy || Boolean(check && !check.pass && !check.failed)} onClick={() => stage("accept")}>采用这一镜</button>
          </> : null}
          {kind ? <>
            {kind === "video" ? <label className="nv-sub block">视频生成方式 <select value={reference ? "reference" : "normal"} disabled={busy} onChange={(e) => { setReference(e.target.value === "reference"); setApproval(null); }}>
              <option value="reference">参考 3D 预览视频</option><option value="normal">只参考第一张画面</option>
            </select></label> : null}
            {kind === "video" && reference ? <p className="nv-sub">报价会把第一张画面和 3D 预览视频传给 Higgsfield 估价；此操作不会生成视频。</p> : null}
            <label className="nv-sub block">重做原因（重做时填写） <input value={reason} disabled={busy} onChange={(e) => { setReason(e.target.value); setApproval(null); }} /></label>
            <button className="nv-primary" type="button" disabled={busy || Boolean(run && !run.error)} onClick={() => requestQuote(kind)}>
              {kind === "frame" ? "查看第一张画面的价格" : reference ? "上传参考素材并查看价格" : "查看视频价格"}
            </button>
          </> : null}
        </>}
        {approval ? <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 space-y-2" role="region" aria-label="生成报价">
          <h2>本次合计 {money(approval.quote.approvalUsd)}</h2>
          <p className="nv-sub">生成 {money(approval.quote.costUsd)} · 剧本检查 {money(approval.quote.storyCheckUsd)} · 画面检查 {money(approval.quote.visualCheckUsd)}</p>
          {[...approval.quote.blocked, ...approval.quote.warnings].map((line, i) => <p className="nv-sub" key={i}>{line}</p>)}
          {approval.quote.conflicts.map(({ msg }, i) => <p className="nv-error" key={i}>{msg}</p>)}
          {approval.quote.conflicts.length ? <label className="nv-sub flex gap-2"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />我已看过以上提醒</label> : null}
          {noProvider ? <p className="nv-sub">本机还没有配置对应的生成服务，不能提交生成。</p> : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="nv-primary" disabled={busy || noProvider || !!approval.quote.blocked.length || (approval.quote.conflicts.length > 0 && !ack)} onClick={() => void perform(async () => {
              const { request, quote } = approval;
              const r = await runJobAction(v.id, request.shot, request.kind, request.seconds, request.reason, false, quote.approvalUsd, "", request.reference);
              if (!r.result) throw new Error(r.error);
              setLive(r.result);
              setApproval(null);
              setReason("");
            })}>确认支付并生成</button>
            <button type="button" disabled={busy} onClick={() => setApproval(null)}>取消</button>
          </div>
        </div> : null}
        {message ? <p className="nv-error" role="alert">{message}</p> : null}
        <p className="nv-sub">需要编辑完整分镜、处理检查问题或调整导出细节？<Link href={expert} className="text-blue-700 underline">打开专家工作台</Link></p>
      </article>
    </div>
  </section>;
}
