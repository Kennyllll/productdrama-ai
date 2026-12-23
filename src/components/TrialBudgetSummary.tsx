"use client";

import { useTrial } from "@/components/AppShell";
import type { TrialBudget } from "@/lib/trial-budget-poll";

export function TrialBudgetSummary({ initial }: { initial: TrialBudget }) {
  const trial = useTrial();
  const budget = (trial?.budget ?? initial.budget).toFixed(2);
  const spent = (trial?.spent ?? initial.spent).toFixed(2);
  return (
    <p className="mb-4 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm text-amber-100">
      试用版从开通到现在花了 <b>${`$${spent}`}</b>，最多 ${`$${budget}`}（就是左上角那个数）。下面的金额是这个产品从一开始的全部花费，包括开通试用以前做的视频，开通前的不算进 ${`$${budget}`}。
    </p>
  );
}
