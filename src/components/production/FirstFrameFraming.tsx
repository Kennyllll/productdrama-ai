"use client";

import { useRef, useState, type PointerEvent } from "react";
import type { FrameBox } from "@/lib/product-framing";

type Point = { x: number; y: number };
const rectangle = (a: Point, b: Point): FrameBox => ({
  left: Math.min(a.x, b.x), top: Math.min(a.y, b.y),
  right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y),
});

export function FirstFrameFraming({ url, disabled, onFit }: { url: string; disabled: boolean; onFit: (box: FrameBox) => string }) {
  const start = useRef<Point | null>(null);
  const image = useRef<HTMLImageElement>(null);
  const [box, setBox] = useState<FrameBox | null>(null);
  const [status, setStatus] = useState("");
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const unit = (n: number) => Math.min(1, Math.max(0, n));
    return { x: unit((e.clientX - r.left) / r.width), y: unit((e.clientY - r.top) / r.height) };
  };
  return <details className="space-y-2">
    <summary className="cursor-pointer text-white">按第一张画面对齐镜头开头</summary>
    <p>在第一张画面里拖出一个框，刚好围住整个产品。对齐后还可以微调开头，后面的镜头位置会一起移动。</p>
    <div role="group" aria-label="在第一张画面上框选产品" className="relative w-fit max-w-full cursor-crosshair touch-none select-none"
      onPointerDown={(e) => {
        if (!image.current?.naturalWidth || !e.isPrimary || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = point(e);
        setBox(rectangle(start.current, start.current));
        setStatus("");
      }}
      onPointerMove={(e) => { if (start.current && e.isPrimary) setBox(rectangle(start.current, point(e))); }}
      onPointerUp={(e) => {
        if (!start.current || !e.isPrimary) return;
        setBox(rectangle(start.current, point(e)));
        start.current = null;
      }}
      onPointerCancel={() => { start.current = null; setBox(null); }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={image} src={url} alt="第一张画面" className="pointer-events-none block max-h-80 max-w-full rounded" draggable={false} onError={() => setStatus("没能加载第一张画面，请刷新后再试。")} />
      {box ? <div aria-hidden="true" className="pointer-events-none absolute border-2 border-amber-400 bg-amber-400/15"
        style={{ left: `${box.left * 100}%`, top: `${box.top * 100}%`, width: `${(box.right - box.left) * 100}%`, height: `${(box.bottom - box.top) * 100}%` }} /> : null}
    </div>
    <button type="button" disabled={disabled || !box || box.right - box.left < 0.01 || box.bottom - box.top < 0.01}
      className="rounded border border-white/10 px-2 py-1 text-neutral-200 disabled:opacity-40"
      onClick={() => box && setStatus(onFit(box))}>对齐到框选位置</button>
    {status ? <p role="status">{status}</p> : null}
  </details>;
}
