"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { deleteNoviceShort, setNoviceShortArchived } from "@/app/make/actions";
import { noviceHref } from "@/lib/novice-flow";
import { noviceError } from "@/lib/novice-error";
import { askConfirm } from "@/components/ConfirmHost";
import { PhotoTile } from "./PhotoTile";

export type ShortCard = {
  id: string; project: string; product: string; title: string; updatedAt: string; thumb?: string;
  status: "草稿" | "制作中" | "有镜头成片" | "已完成"; archived: boolean; hasShots: boolean;
};

const filters = [
  { id: "all", name: "全部" }, { id: "active", name: "进行中" },
  { id: "done", name: "已完成" }, { id: "archived", name: "已归档" },
];
const dateLabel = new Intl.DateTimeFormat("zh-CN", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

export function ExistingShorts({ cards, selectedProduct, newShortHref, filter }: { cards: ShortCard[]; selectedProduct?: string; newShortHref?: string; filter?: string }) {
  const router = useRouter();
  const [pending, setPending] = useState("");
  const [notice, setNotice] = useState("");
  const current = filters.some((item) => item.id === filter) ? filter : "all";
  const groups = (id: string) => cards.filter((v) =>
    id === "archived" ? v.archived : !v.archived && (id === "all" || (v.status === "已完成") === (id === "done")));
  const visible = groups(current ?? "all");
  const href = (id: string) => {
    const url = new URLSearchParams();
    if (selectedProduct) url.set("product", selectedProduct);
    if (id !== "all") url.set("shorts", id);
    return url.size ? `/make?${url}` : "/make";
  };
  async function change(v: ShortCard, remove = false) {
    if (remove && !await askConfirm(`删除「${v.title}」？删除后会从列表移除，不能在这里撤销。只想暂时隐藏的话，请用归档。`, "确认删除")) return;
    setPending(v.id);
    setNotice("");
    try {
      const result = await (remove ? deleteNoviceShort(v.project, v.id) : setNoviceShortArchived(v.project, v.id, !v.archived));
      if (result?.error) throw new Error(result.error);
      router.refresh();
      setNotice(remove ? "短片已删除。" : v.archived ? "短片已还原。" : "短片已归档，可在「已归档」中还原。");
    } catch (e) { setNotice(noviceError(e, "没能更新短片，请再试一次。")); }
    finally { setPending(""); }
  }
  return <section className="nv-library" aria-labelledby="nv-short-library">
    <header className="nv-library-header">
      <div className="nv-library-title">
        <h2 id="nv-short-library">已有短片</h2>
        {newShortHref ? <Link className="nv-button nv-primary nv-new-short" href={newShortHref}>＋ 新建短片</Link> : null}
      </div>
      <p className="nv-sub">最近更新在前。归档只隐藏短片，不删除素材。</p>
      <nav aria-label="短片筛选" className="nv-library-filters">{filters.map(({ id, name }) =>
        <Link key={id} className="nv-button" href={href(id)} scroll={false} aria-current={id === current ? "page" : undefined}>{name} <small>{groups(id).length}</small></Link>)}</nav>
      {notice ? <p className="nv-sub" role="status">{notice}</p> : null}
    </header>
    <div className="nv-library-body" role="group" aria-label="短片列表" tabIndex={0}>
      {visible.length ? <ul className="nv-library-grid">{visible.map((v) => <li key={v.id} className="nv-short-card">
        <PhotoTile src={v.thumb} label={v.title} iconOnly />
        <div className="nv-short-info">
          <span className="nv-short-status" data-finished={v.status === "已完成"}>{v.status}</span>
          <h3 title={v.title}>{v.title}</h3>
          <span className="nv-sub" title={v.product}>{v.product}</span>
          <span className="nv-sub">更新于 <time dateTime={v.updatedAt} title="协调世界时（UTC）">{dateLabel.format(new Date(v.updatedAt))}</time></span>
          <div className="nv-short-actions">
            {v.archived ? null : v.status === "已完成" ? <Link className="nv-button nv-primary" href={noviceHref(v.project, v.id, 3)}>看成片</Link> :
              v.hasShots ? <Link className="nv-button nv-primary" href={noviceHref(v.project, v.id, 2)}>继续制作</Link> :
                <Link className="nv-button" href={`/projects/${v.project}/shorts/${v.id}`}>专家模式编辑</Link>}
            {!v.archived && v.status === "有镜头成片" ? <Link className="nv-button" href={noviceHref(v.project, v.id, 3)}>看镜头</Link> : null}
            <button type="button" disabled={Boolean(pending)} aria-label={`${v.archived ? "还原" : "归档"}：${v.title}`} onClick={() => void change(v)}>
              {pending === v.id ? "处理中…" : v.archived ? "还原" : "归档"}
            </button>
            <button type="button" className="nv-short-delete" disabled={Boolean(pending)} aria-label={`删除：${v.title}`} onClick={() => void change(v, true)}>删除</button>
          </div>
        </div>
      </li>)}</ul> : <p className="nv-card nv-sub">{current === "archived" ? "暂无已归档短片。" : "这里还没有短片。"}</p>}
    </div>
  </section>;
}
