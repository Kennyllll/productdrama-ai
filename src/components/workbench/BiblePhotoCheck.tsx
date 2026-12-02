"use client";

// 产品细节：关键几何、Logo 位置确认前，AI 逐句对照实物照；花钱前先弹框
import { useState } from "react";
import { useRouter } from "next/navigation";
import { askConfirm } from "@/components/ConfirmHost";
import { bibleCheckQuoteAction, checkBiblePhotosAction } from "@/app/actions";
import { PHOTO_KEYS } from "@/lib/bible-photo-check";

export function BiblePhotoCheck({ projectId, form }: { projectId: string; form: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function run() {
    const el = document.getElementById(form) as HTMLFormElement | null;
    const fd = el ? new FormData(el) : null;
    const values = Object.fromEntries(PHOTO_KEYS.map((k) => [k, String(fd?.get(`bible.${k}.value`) ?? "")]));
    setMsg(null);
    const q = await bibleCheckQuoteAction(projectId, values);
    if (q.error) return setMsg({ ok: false, text: q.error });
    const yes = await askConfirm(
      [
        "花钱审批 · 产品资料对照实物照",
        "",
        "模型：Gemini 看图（Gemini 不能用时换 Kimi K3）",
        `看几张：${q.photos} 张实物照，逐句查 ${q.labels?.join("、")}`,
        "本次费用：AI 看 2 遍，Gemini 约 $0.02；换 K3 约 $0.03–$0.10",
        `这个产品累计已花：$${(q.spent ?? 0).toFixed(2)}（产品资料没有单独预算）`,
        "",
        "对不上的句子会标红，并给出照片上的写法。",
      ].join("\n"),
    );
    if (!yes) return;
    setBusy(true);
    try {
      const r = await checkBiblePhotosAction(projectId, values);
      setMsg(r.error ? { ok: false, text: r.error } : { ok: !r.bad, text: r.bad ? `有 ${r.bad} 句和实物照对不上，已在上面标红。点「用这句」就改成照片上的样子。` : "都和实物照对得上，可以勾「已确认」再保存。" });
      router.refresh();
    } catch {
      setMsg({ ok: false, text: "没检查成：连不上本地服务" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-amber-400/30 bg-amber-400/5 p-3 text-sm">
      <p className="text-amber-100">「关键几何」和「Logo 位置」出图时照着画，要先让 AI 对照实物照，对得上才能勾「已确认」。</p>
      <button type="button" onClick={run} disabled={busy} className="rounded-md bg-amber-400 px-3 py-1.5 font-medium text-black disabled:opacity-50">
        {busy ? "AI 正在对照实物照…" : "对照实物照检查（花钱前先问你）"}
      </button>
      {msg ? <p role="status" className={msg.ok ? "text-emerald-300" : "text-rose-300"}>{msg.text}</p> : null}
    </div>
  );
}
