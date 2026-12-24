"use client";

import { useActionState, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { saveProductAction } from "@/app/actions";
import { BibleRow } from "@/components/workbench/BibleRow";
import { BiblePhotoCheck } from "@/components/workbench/BiblePhotoCheck";
import { RecoverableImage } from "@/components/RecoverableImage";
import type { FormState, ProductBibleField } from "@/lib/types";

export function ShortBrand({ projectId, asset, position, children }: {
  projectId: string;
  asset: { id: string; name: string } | null;
  position: ProductBibleField | null;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [result, save, saving] = useActionState<FormState, FormData>(saveProductAction, {});
  const form = "short-brand-position";
  const upload = async () => {
    const image = file.current?.files?.[0];
    if (!image) return setMessage("请先选择一张 Logo 图片。");
    const body = new FormData();
    body.append("kind", "logo");
    body.append("angle", "Logo");
    body.append("file", image);
    setBusy(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/assets`, { method: "POST", body });
      const data = await res.json() as { added?: number; errors?: string[] };
      if (!res.ok || !data.added) {
        setMessage(`「${image.name}」没上传成功。${data.errors?.join("；") ?? ""} 请换张图片或再试一次。`);
        return;
      }
      setMessage("Logo 已保存。其他使用这个产品的短片也会用到它。");
      if (file.current) file.current.value = "";
      router.refresh();
    } catch {
      setMessage(`「${image.name}」没上传成功。检查本地服务是否开启，再试一次。`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="space-y-4 text-sm text-neutral-200">
      <div>
        <h3 className="font-semibold">1. 上传品牌标志（Logo）</h3>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {asset ? <RecoverableImage src={`/api/assets/${asset.id}`} alt={`Logo：${asset.name}`} className="h-16 w-16 rounded bg-white object-contain" /> : <p className="text-neutral-400">还没有 Logo。</p>}
          <input ref={file} type="file" aria-label="选择 Logo 图片" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="max-w-full text-xs" />
          <button type="button" disabled={busy} onClick={() => void upload()} className="rounded-md bg-amber-400 px-3 py-1.5 font-medium text-black disabled:opacity-50">{busy ? "正在上传…" : asset ? "替换 Logo" : "上传 Logo"}</button>
        </div>
        {message ? <p className="mt-1" role="status">{message}</p> : null}
      </div>
      <div>
        <h3 className="font-semibold">2. 写清 Logo 在产品哪里</h3>
        {position ? <>
          <form id={form} action={save} className="mt-2 space-y-2">
            <input type="hidden" name="projectId" value={projectId} />
            <ul><BibleRow key={projectId} f={position} form={form} /></ul>
            <button type="submit" disabled={saving} className="rounded border border-white/20 px-3 py-1.5 disabled:opacity-50">{saving ? "正在保存…" : "保存位置"}</button>
            {result.error || result.ok ? <p role="status">{result.error ?? result.ok}</p> : null}
          </form>
          <div className="mt-2"><BiblePhotoCheck projectId={projectId} form={form} /></div>
        </> : <p className="text-neutral-400">请先在产品资料补齐基本信息。</p>}
      </div>
      <div>
        <h3 className="mb-2 font-semibold">3. 检查视频里的 Logo</h3>
        {children}
      </div>
    </section>
  );
}
