import { DAILY, portraitState, type Family } from "./families";
import { sceneRefVersion, type Scene } from "./shorts-scenes";
import type { AssetRecord } from "./types";

export type ChoicePhoto = { id: string; label: string; src?: string };
export type PhotoChoice = { id: string; label: string; photos?: ChoicePhoto[] };

export function familyPhotoChoice(family: Family): PhotoChoice {
  return {
    id: family.id,
    label: family.name,
    photos: family.members.map((member) => {
      const portraits = member.portraits ?? {};
      const look = [DAILY, ...Object.keys(portraits).filter((key) => key !== DAILY)].find((key) => {
        const state = portraitState(member, portraits[key], key);
        return state === "ok" || state === "wear";
      });
      return { id: member.id, label: member.name, src: look ? `/api/family-portraits/${family.id}/${portraits[look].file}` : undefined };
    }),
  };
}

export function scenePhotoChoice(scene: Scene): PhotoChoice {
  const version = scene.versions.at(-1);
  const job = version && sceneRefVersion(scene, version)?.refJobId;
  return { id: scene.id, label: scene.name, photos: [{ id: scene.id, label: scene.name, src: job ? `/api/shorts/${job}` : undefined }] };
}

export function productPhoto(assets: Pick<AssetRecord, "id" | "kind" | "colorId">[], colorId: string | null = null): string | undefined {
  const photo = assets.find((asset) => asset.colorId === colorId && (colorId === null
    ? asset.kind === "product_photo" || asset.kind === "white_photo"
    : asset.kind === "color_photo" || asset.kind === "product_photo" || asset.kind === "white_photo"));
  return photo ? `/api/assets/${photo.id}` : undefined;
}
