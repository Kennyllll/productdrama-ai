export type PhotoSize = "card" | "detail";

export function photoUrl(src: string, size: PhotoSize): string {
  if (!/^\/api\/(?:assets|family-portraits|shorts)\//.test(src)) return src;
  return `${src}${src.includes("?") ? "&" : "?"}photo=${size}`;
}
