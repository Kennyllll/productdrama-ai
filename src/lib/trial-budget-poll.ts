export type TrialBudget = { budget: number; spent: number };

export function watchTrialBudget(
  page: Pick<Document, "hidden" | "addEventListener" | "removeEventListener">,
  read: (signal: AbortSignal) => Promise<TrialBudget | null>,
  update: (data: TrialBudget) => void,
): () => void {
  let request: AbortController | null = null;
  const tick = async () => {
    if (page.hidden || request) return;
    const controller = new AbortController();
    request = controller;
    try {
      const data = await read(controller.signal);
      if (data && !controller.signal.aborted) update(data);
    } catch {
      // 保留上一次确认的金额，下次再查。
    } finally {
      if (request === controller) request = null;
    }
  };
  const onVisibility = () => {
    if (page.hidden) {
      request?.abort();
      request = null;
    } else void tick();
  };
  page.addEventListener("visibilitychange", onVisibility);
  const timer = setInterval(tick, 5000);
  void tick();
  return () => {
    clearInterval(timer);
    page.removeEventListener("visibilitychange", onVisibility);
    request?.abort();
  };
}
