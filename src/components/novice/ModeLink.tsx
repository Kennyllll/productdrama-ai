"use client";

import Link from "next/link";
import { rememberWorkbench } from "@/app/make/actions";

export function ModeLink({ expert, href }: { expert: boolean; href: string }) {
  return <Link className={expert ? "text-sm text-slate-600 hover:text-blue-700" : "text-sm text-sky-300 hover:underline"} href={href}
    onNavigate={(e) => { e.preventDefault(); void rememberWorkbench(expert).then(() => { window.location.href = href; }); }}>
    {expert ? "专家模式" : "返回新手模式"}
  </Link>;
}
