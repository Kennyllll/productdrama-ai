export const MODE_COOKIE = "pd_workbench_mode";

export function noviceHref(project?: string, video?: string, step?: 2 | 3, shot?: string) {
  const query = new URLSearchParams();
  if (project) query.set("product", project);
  if (video) query.set("video", video);
  if (step) query.set("step", String(step));
  if (shot) query.set("shot", shot);
  return query.size ? `/make?${query}` : "/make";
}

export const noviceStep = (step: string | undefined, hasVideo: boolean) =>
  hasVideo && (step === "2" || step === "3") ? Number(step) : 1;
