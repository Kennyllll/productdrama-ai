import { DAILY, portraitState, type Family } from "./families";
import { figuresOf } from "./figures";
import type { ShortShot, ShortVideo } from "./shorts";
import type { Scene } from "./shorts-scenes";
import type { AssetRecord } from "./types";

export type ChoicePhoto = { id: string; label: string; src?: string; note?: string };
export type PhotoChoice = { id: string; label: string; aliases?: string[]; photos?: ChoicePhoto[]; occasionPhotos?: Record<string, ChoicePhoto> };

export function familyPhotoChoice(family: Family, available: (file: string) => boolean = () => true, frame?: (memberId: string) => string | undefined): PhotoChoice {
  return {
    id: family.id,
    label: family.name,
    photos: family.members.map((member) => {
      const portraits = member.portraits ?? {};
      const portraitUrl = (file: string) => `/api/family-portraits/${family.id}/${file}`;
      const look = [DAILY, ...Object.keys(portraits).filter((key) => key !== DAILY)].find((key) => {
        const state = portraitState(member, portraits[key], key);
        return (state === "ok" || state === "wear") && available(portraits[key].file);
      });
      const fallback = !look ? frame?.(member.id) : undefined;
      return { id: member.id, label: member.name, src: look ? portraitUrl(portraits[look].file) : fallback,
        ...(fallback ? { note: "已有镜头画面" } : {}) };
    }),
  };
}

export function frameMember(video: Pick<ShortVideo, "families">, shot: Pick<ShortShot, "family" | "layout" | "hook" | "frameCheck" | "frameJobId">) {
  const { families } = video;
  const familyId = families?.[String(shot.family ?? 1)] ?? families?.["1"] ?? Object.values(families ?? {})[0];
  const figures = shot.layout && figuresOf(shot.layout);
  const memberId = figures && figures.length === 1 ? figures[0].memberId : undefined;
  return familyId && memberId && !shot.hook?.selfie && shot.frameCheck?.pass && shot.frameCheck.jobId === shot.frameJobId
    ? { familyId, memberId } : undefined;
}

export function scenePhotoChoices(scenes: Scene[], reference: (id: string, theme: string) => string | undefined,
  frame: (sceneId: string, theme: string) => string | undefined, themes: string[] = []): PhotoChoice[] {
  const names = new Set(scenes.map((scene) => scene.name.trim()));
  const groups = new Map<string, Scene[]>();
  for (const scene of scenes) {
    const name = scene.name.trim();
    const copied = scene.versions.some((version) => version.note.startsWith("从模板「")) || names.has(name.split(/[（(]/)[0].trim());
    const base = copied ? name.replace(/\s*[（(].*$/, "").trim() : name;
    const unnumbered = base.replace(/\s+\d+$/, "");
    const label = (names.has(unnumbered) ? unnumbered : base) || name;
    const related = groups.get(label) ?? [];
    related.push(scene);
    groups.set(label, related);
  }
  const ownPhoto = (scene: Scene, theme: string) => {
    for (const version of [...scene.versions].reverse()) {
      const src = version.refJobId && reference(version.refJobId, theme);
      if (src) return src;
    }
  };
  return Array.from(groups, ([label, related]) => {
    const main = related.find((scene) => scene.name.trim() === label) ?? related[0];
    const variants = related.filter((scene) => scene !== main);
    const photo = (theme: string): ChoicePhoto => {
      const ownRef = ownPhoto(main, theme);
      const ownFrame = !ownRef ? frame(main.id, theme) : undefined;
      const other = !ownRef && !ownFrame ? variants.map((scene) => ownPhoto(scene, theme) ?? frame(scene.id, theme)).find(Boolean) : undefined;
      const note = ownFrame ? "已有镜头画面" : other ? "同类场地参考" : undefined;
      return { id: main.id, label, src: ownRef ?? ownFrame ?? other, ...(note ? { note } : {}) };
    };
    const occasionPhotos = Object.fromEntries(themes.flatMap((theme) => {
      const variant = photo(theme);
      return variant.src ? [[theme, variant]] : [];
    }));
    return { id: main.id, label, aliases: variants.map((scene) => scene.id), photos: [photo("none")], occasionPhotos };
  });
}

export function productPhoto(assets: Pick<AssetRecord, "id" | "kind" | "colorId">[], colorId: string | null = null): string | undefined {
  const photo = assets.find((asset) => asset.colorId === colorId && (colorId === null
    ? asset.kind === "product_photo" || asset.kind === "white_photo"
    : asset.kind === "color_photo" || asset.kind === "product_photo" || asset.kind === "white_photo"));
  return photo ? `/api/assets/${photo.id}` : undefined;
}
