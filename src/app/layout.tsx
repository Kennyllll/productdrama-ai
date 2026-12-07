import type { Metadata } from "next";
import { AppShell } from "@/components/AppShell";
import { ConfirmHost } from "@/components/ConfirmHost";
import { NavProgress } from "@/components/NavProgress";
import { UpdateBanner } from "@/components/UpdateBanner";
import { Suspense } from "react";
import { listLocalProjects } from "@/lib/repo";
import { currentActor } from "@/lib/admin";
import { AdminProvider } from "@/components/admin/AdminContext";
import { trialProject, trialSpend } from "@/lib/trial";
import "./globals.css";

export const metadata: Metadata = {
  title: "ProductDrama AI · 产品短剧工作台",
  description: "产品电影级连续短剧制作工作台（本地原型）",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const only = trialProject();
  const projects = listLocalProjects()
    .filter((p) => !only || p.id === only)
    .map((p) => ({ id: p.id, name: p.name, kind: p.kind }));
  const actor = await currentActor();
  const spend = only ? trialSpend() : null;
  const trial = only ? { projectId: only, spent: spend?.spent ?? null, budget: spend?.budget ?? null } : null;
  return (
    <html lang="zh-CN">
      <body className="antialiased">
        <AdminProvider actor={actor}>
          <AppShell projects={projects} trial={trial}>{children}</AppShell>
        </AdminProvider>
        <ConfirmHost />
        <UpdateBanner />
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
      </body>
    </html>
  );
}
