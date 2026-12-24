"use client";

/* eslint-disable @next/next/no-img-element -- local authorized asset URLs */
import { useState } from "react";
import { imageRetryUrl } from "@/lib/image-retry";

export function RecoverableImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  return <ImageAttempt key={src} src={src} alt={alt} className={className} />;
}

function ImageAttempt({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  return failed ? (
    <div role="status" className="nodrag space-y-1 rounded-md border border-rose-400/30 bg-neutral-950 p-2 text-xs text-rose-200">
      <p className="break-words">「{alt}」没有显示。</p>
      <button type="button" className="rounded border border-white/20 px-2 py-1 text-neutral-100" onClick={() => { setFailed(false); setAttempt(Date.now()); }}>重试加载</button>
    </div>
  ) : <img src={attempt ? imageRetryUrl(src, attempt) : src} alt={alt} draggable={false} onError={() => setFailed(true)} className={className} />;
}
