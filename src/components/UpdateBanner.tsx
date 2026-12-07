"use client";

import { useEffect, useState } from "react";

/** 平台更新以后，开着的旧页面按钮会点了没反应：发现版本变了就提示刷新 */
export function UpdateBanner() {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    let live = true;
    let mine = "";
    // 打开页面时记下当时的构建编号，之后变了就说明平台更新过
    const check = () =>
      fetch("/api/build", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { id?: string } | null) => {
          if (!live || !j?.id) return;
          if (!mine) mine = j.id;
          else if (j.id !== mine) setStale(true);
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
    };
  }, []);
  if (!stale) return null;
  return (
    <div role="alert" className="fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-3 bg-amber-400 px-4 py-2 text-sm font-medium text-black shadow-lg">
      平台刚更新过，这个页面是旧的，按钮可能点了没反应。
      <button type="button" className="rounded bg-black px-3 py-1 text-white hover:bg-neutral-800" onClick={() => window.location.reload()}>
        刷新页面
      </button>
    </div>
  );
}
