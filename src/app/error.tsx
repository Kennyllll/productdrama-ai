"use client";

import Link from "next/link";
import { useEffect } from "react";
import { autoNext, readAutoRun } from "@/lib/auto-run";
import { isStaleActionError, STALE_ACTION_MESSAGE } from "@/lib/stale-action";

/** 页面出错：不显示英文堆栈，只给两个能点的出路 */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const stale = isStaleActionError(error);
  useEffect(() => {
    if (stale) return;
    console.error(error);
    // 一键摆好在后台小窗里出错：记下这一镜，接着做下一镜，别让视频页一直转圈
    const run = new URLSearchParams(window.location.search).has("capture") ? readAutoRun() : null;
    if (run) autoNext(run.videoId, run.cur, "3D 页出错了，刷新页面再试");
  }, [error, stale]);
  return (
    <div role="alert" className="mx-auto max-w-xl px-6 py-16 text-center">
      <p className="text-xl font-semibold text-white">{stale ? STALE_ACTION_MESSAGE : "这个页面出错了"}</p>
      {stale ? null : <p className="mt-2 text-sm text-neutral-300">你做的修改已经保存的不会丢。先点「重新加载」；还不行就回项目中心。</p>}
      <div className="mt-6 flex justify-center gap-3">
        <button onClick={stale ? () => window.location.reload() : reset} className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-medium text-black hover:bg-amber-300">
          {stale ? "刷新页面" : "重新加载"}
        </button>
        <Link href="/dashboard" className="rounded-lg border border-white/20 px-4 py-2 text-sm text-neutral-200 hover:bg-white/10">
          回项目中心
        </Link>
      </div>
      {error.digest ? <p className="mt-6 text-xs text-neutral-400">出错编号：{error.digest}（发给管理员）</p> : null}
    </div>
  );
}
