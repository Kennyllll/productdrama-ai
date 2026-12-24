"use client";

/* eslint-disable @next/next/no-img-element -- local authorized asset URLs */
import { useCallback, useState } from "react";
import { imageRetryUrl } from "@/lib/image-retry";

type ImageProps = { src: string; alt: string; className?: string; loading?: "eager" | "lazy"; skeleton?: boolean };

export function RecoverableImage(props: ImageProps) {
  return <ImageAttempt key={props.src} {...props} />;
}

function ImageAttempt({ src, alt, className, loading, skeleton }: ImageProps) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const attach = useCallback((img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalWidth) setLoaded(true);
  }, []);
  const img = <img ref={skeleton ? attach : undefined} src={attempt ? imageRetryUrl(src, attempt) : src} alt={alt} draggable={false}
    loading={loading} decoding={loading ? "async" : undefined} onLoad={skeleton ? () => setLoaded(true) : undefined}
    onError={() => setFailed(true)} className={className} style={skeleton && !loaded ? { visibility: "hidden" } : undefined} />;
  return failed ? (
    <div role="status" className="nodrag space-y-1 rounded-md border border-rose-400/30 bg-neutral-950 p-2 text-xs text-rose-200">
      <p className="break-words">「{alt}」没有显示。</p>
      <button type="button" className="rounded border border-white/20 px-2 py-1 text-neutral-100" onClick={() => { setFailed(false); setLoaded(false); setAttempt(Date.now()); }}>重试加载</button>
    </div>
  ) : skeleton ? <div className="relative h-full w-full">
    {img}
    {!loaded ? <span aria-hidden="true" className="pointer-events-none absolute inset-0 animate-pulse rounded bg-slate-300/70 motion-reduce:animate-none" /> : null}
  </div> : img;
}
