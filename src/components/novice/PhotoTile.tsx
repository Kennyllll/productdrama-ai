import { useId, useRef, useState } from "react";
import { RecoverableImage } from "@/components/RecoverableImage";
import { photoUrl } from "@/lib/photo-size";

export function PhotoTile({ src, label, eager }: { src?: string; label: string; eager?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [open, setOpen] = useState(false);
  if (!src) return <div className="nv-photo-frame"><span className="nv-sub">暂无照片</span></div>;
  return <div className="nv-photo-frame">
    <RecoverableImage src={photoUrl(src, "card")} alt={label} loading={eager ? "eager" : "lazy"} skeleton className="nv-photo-img" />
    <button className="nv-photo-zoom" type="button" aria-label={`放大查看：${label}`}
      onClick={() => { dialog.current?.showModal(); setOpen(true); }}><span>放大</span></button>
    <dialog ref={dialog} className="nv-photo-dialog" aria-labelledby={title} onClose={() => setOpen(false)}
      onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <div className="nv-photo-dialog-content">
        <header><h2 id={title}>{label}</h2><button type="button" onClick={() => dialog.current?.close()}>关闭</button></header>
        {open ? <RecoverableImage src={photoUrl(src, "detail")} loading="eager" alt={label} className="nv-photo-detail" /> : null}
      </div>
    </dialog>
  </div>;
}
