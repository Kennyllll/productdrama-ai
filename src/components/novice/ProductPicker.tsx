"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { RecoverableImage } from "@/components/RecoverableImage";
import { createNoviceDraft } from "@/app/make/actions";
import { noviceHref } from "@/lib/novice-flow";
import { noviceError } from "@/lib/novice-error";

export type PickProduct = { id: string; name: string; photo?: string; model: boolean };
export type PickVideo = { id: string; title: string; finished: boolean; editable: boolean };

export function ProductPicker({ products, product, videos, limited }: { products: PickProduct[]; product?: string; videos: PickVideo[]; limited: boolean }) {
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const selected = products.find((p) => p.id === product);
  const perform = async (work: () => Promise<void>) => {
    setBusy(true);
    setNotice("");
    try { await work(); } catch (e) { setNotice(noviceError(e, "请再试一次。")); } finally { setBusy(false); }
  };
  const upload = (image?: File) => {
    if (!image || limited || busy) return;
    void perform(async () => {
      const form = new FormData();
      form.set("file", image);
      const response = await fetch("/api/novice-product", { method: "POST", body: form });
      const data = await response.json() as { id?: string; error?: string };
      if (!response.ok || !data.id) throw new Error(data.error ?? "文件没上传成功");
      router.push(noviceHref(data.id));
    });
  };
  return <section className="nv-picker">
    <h1>先选一个产品</h1>
    <p className="nv-sub">{limited ? "这个试用入口只开放下方的产品。" : "上传你的产品，或选一个已有产品。产品种类不限。"}</p>
    {!limited ? <div className="nv-upload" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); upload(e.dataTransfer.files[0]); }}>
      <div className="nv-icon" aria-hidden="true">↑</div>
      <h2>放入产品照片或 3D 模型</h2>
      <p className="nv-sub">把文件拖到这里，也可以点按钮选择。没有模型会自动用简单形状摆位。</p>
      <input ref={file} hidden type="file" accept=".jpg,.jpeg,.png,.webp,.glb" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
      <button type="button" disabled={busy} onClick={() => file.current?.click()}>选择照片或模型</button>
    </div> : null}
    {products.length ? <>
      <p className="nv-sub mt-6 mb-3">已有产品</p>
      <div className="nv-tiles">{products.map((p) => <div key={p.id} className="nv-tile" data-selected={p.id === product}>
        <span className="nv-thumb">{p.photo ? <RecoverableImage src={p.photo} alt={p.name} className="h-full w-full object-contain" /> : <span aria-hidden="true">◇</span>}</span>
        <button type="button" aria-pressed={p.id === product} disabled={busy} onClick={() => { setNotice(""); router.push(noviceHref(p.id)); }}>
          <strong>{p.name}</strong><small>{p.model ? "有 3D 模型" : p.photo ? "有产品照片" : "还没有素材"}</small>
        </button>
      </div>)}</div>
    </> : null}
    {videos.length ? <div className="mt-6">
      <h2>已有短片</h2>
      <ul className="mt-2 space-y-2">{videos.map((item) => <li key={item.id} className="nv-row">
        <span>{item.title}</span>
        <span className="flex flex-wrap gap-2">
          {item.editable ? <a className="nv-button" href={noviceHref(product, item.id, 2)}>继续排动作</a> : null}
          {item.finished ? <a className="nv-button" href={noviceHref(product, item.id, 3)}>看成片</a> : null}
        </span>
      </li>)}</ul>
    </div> : null}
    {notice ? <p className="nv-error mt-4" role="status">{notice}</p> : null}
    <div className="mt-6 flex justify-end">
      <button type="button" className="nv-primary" disabled={busy || !selected || (!selected.photo && !selected.model)}
        onClick={() => void perform(async () => {
          if (!selected) return;
          const result = await createNoviceDraft(selected.id);
          if (!result.id) throw new Error(result.error);
          router.push(noviceHref(selected.id, result.id, 2));
        })}>{busy ? "正在保存…" : "下一步，排动作 →"}</button>
    </div>
  </section>;
}
