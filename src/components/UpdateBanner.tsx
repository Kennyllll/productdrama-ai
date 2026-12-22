"use client";

import { useEffect, useState } from "react";
import { isStaleActionError, isStaleActionResponse, STALE_ACTION_EVENT, STALE_ACTION_MESSAGE } from "@/lib/stale-action";

/** 平台更新以后，开着的旧页面按钮会点了没反应：发现版本变了就提示刷新 */
export function UpdateBanner() {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    let live = true;
    let mine = "";
    const stalePage = () => window.dispatchEvent(new Event(STALE_ACTION_EVENT));
    const show = () => setStale(true);
    const fetchBefore = window.fetch;
    const observe: typeof fetch = async (input, init) => {
      const result = await fetchBefore.call(window, input, init);
      if (result.headers.get("x-nextjs-action-not-found") === "1" &&
        isStaleActionResponse(new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)), result.headers)) stalePage();
      return result;
    };
    const onError = (e: ErrorEvent | PromiseRejectionEvent) => {
      if (isStaleActionError("reason" in e ? e.reason : e.error)) stalePage();
    };
    window.fetch = observe;
    window.addEventListener(STALE_ACTION_EVENT, show);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onError);
    // 打开页面时记下当时的构建编号，之后变了就说明平台更新过
    const check = () =>
      fetch("/api/build", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { id?: string } | null) => {
          if (!live || !j?.id) return;
          if (!mine) mine = j.id;
          else if (j.id !== mine) stalePage();
        })
        .catch(() => {});
    check();
    const t = setInterval(check, 60_000);
    const vis = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("focus", vis);
    return () => {
      live = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("focus", vis);
      window.removeEventListener(STALE_ACTION_EVENT, show);
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onError);
      if (window.fetch === observe) window.fetch = fetchBefore;
    };
  }, []);
  if (!stale) return null;
  return (
    <div role="alert" className="fixed inset-x-0 top-0 z-[1001] flex items-center justify-center gap-3 bg-amber-400 px-4 py-2 text-sm font-medium text-black shadow-lg">
      {STALE_ACTION_MESSAGE}
      <button type="button" className="rounded bg-black px-3 py-1 text-white hover:bg-neutral-800" onClick={() => {
        window.dispatchEvent(new Event(STALE_ACTION_EVENT));
        window.location.reload();
      }}>
        刷新页面
      </button>
    </div>
  );
}
