import { useId, useRef, useState } from "react";
import { RecoverableImage } from "@/components/RecoverableImage";
import { photoUrl } from "@/lib/photo-size";

export function PhotoTile({ src, label, eager, iconOnly }: { src?: string; label: string; eager?: boolean; iconOnly?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [open, setOpen] = useState(false);
  if (!src) return <div className="nv-photo-frame"><span className="nv-sub">暂无照片</span></div>;
  return <div className="nv-photo-frame">
    <RecoverableImage src={photoUrl(src, "card")} alt={label} loading={eager ? "eager" : "lazy"} skeleton className="nv-photo-img" />
    <button className={iconOnly ? "nv-photo-zoom nv-photo-zoom-icon" : "nv-photo-zoom"} type="button" aria-label={`放大查看：${label}`} title="放大照片"
      onClick={() => { dialog.current?.showModal(); setOpen(true); }}>{iconOnly ?
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="10" cy="10" r="6" /><path d="m15 15 5 5M7 10h6m-3-3v6" /></svg> : <span>放大</span>}</button>
    <dialog ref={dialog} className="nv-photo-dialog" aria-labelledby={title} onClose={() => setOpen(false)}
      onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <div className="nv-photo-dialog-content">
        <header><h2 id={title}>{label}</h2><button type="button" onClick={() => dialog.current?.close()}>关闭</button></header>
        {open ? <RecoverableImage src={photoUrl(src, "detail")} loading="eager" alt={label} className="nv-photo-detail" /> : null}
      </div>
    </dialog>
  </div>;
}
