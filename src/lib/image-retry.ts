export function imageRetryUrl(src: string, attempt: number): string {
  const hashAt = src.indexOf("#");
  const hash = hashAt < 0 ? "" : src.slice(hashAt);
  const base = hashAt < 0 ? src : src.slice(0, hashAt);
  return `${base}${base.includes("?") ? "&" : "?"}retry=${attempt}${hash}`;
}
