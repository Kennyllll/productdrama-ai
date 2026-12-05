// 试用版总预算：从 PD_TRIAL_SINCE 起所有花费（账本 + 还在生成中的任务）不超过 PD_TRIAL_BUDGET。没设就不限
import "server-only";
import { getDb } from "@/lib/db";

export const trialProject = () => process.env.PD_TRIAL_PROJECT || "";

export function trialSpend(): { budget: number; spent: number } | null {
  const budget = Number(process.env.PD_TRIAL_BUDGET || 0);
  if (!budget) return null;
  const since = process.env.PD_TRIAL_SINCE || "1970-01-01";
  const db = getDb();
  const ledger = db.prepare("SELECT COALESCE(SUM(usd), 0) AS s FROM ledger WHERE created_at >= ?").get(since) as { s: number };
  const running = db
    .prepare("SELECT COALESCE(SUM(est_usd), 0) AS s FROM gen_jobs WHERE is_test = 0 AND created_at >= ? AND status IN ('submitting', 'submitted', 'unknown')")
    .get(since) as { s: number };
  return { budget, spent: Math.round((ledger.s + running.s) * 100) / 100 };
}

/** 这次花 usd 会不会超过试用版总预算；超了返回原因 */
export function trialBlock(usd: number): string | null {
  const t = trialSpend();
  if (!t) return null;
  const left = Math.round((t.budget - t.spent) * 100) / 100;
  if (usd <= left + 1e-9) return null;
  return `试用版总预算 $${t.budget.toFixed(2)}，已花 $${t.spent.toFixed(2)}，还剩 $${Math.max(0, left).toFixed(2)}，这次要 $${usd.toFixed(2)}，不够了。请联系管理员加额度`;
}

export function assertTrialBudget(usd: number) {
  const why = trialBlock(usd);
  if (why) throw new Error(why);
}
