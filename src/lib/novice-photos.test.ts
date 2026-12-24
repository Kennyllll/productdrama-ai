import assert from "node:assert/strict";
import test from "node:test";
import { DAILY, PRESET_FAMILIES } from "./families";
import { familyPhotoChoice, productPhoto, scenePhotoChoice } from "./novice-photos";
import type { Scene, SceneVersion } from "./shorts-scenes";

test("family cards use adopted portraits with matching faces and retain members without photos", () => {
  const family = PRESET_FAMILIES[0];
  const [first, second, third] = family.members;
  const approved = { file: "daily.jpg", usd: 0, at: "", look: first.look.en, wear: first.wear.en };
  const card = familyPhotoChoice({ ...family, id: "family", updatedAt: "", members: [
    { ...first, portraits: { [DAILY]: approved, halloween: { ...approved, file: "other.jpg" } } },
    { ...second, portraits: { [DAILY]: { ...approved, look: "previous face" }, halloween: { ...approved, file: "holiday.jpg", look: second.look.en } } },
    { ...third, portraitDrafts: { [DAILY]: { ...approved, look: third.look.en } } },
  ] });
  assert.deepEqual(card.photos, [
    { id: first.id, label: first.name, src: "/api/family-portraits/family/daily.jpg" },
    { id: second.id, label: second.name, src: "/api/family-portraits/family/holiday.jpg" },
    { id: third.id, label: third.name, src: undefined },
  ]);
});

test("the product photo never substitutes an unrelated color or a logo", () => {
  const assets = [
    { id: "green", kind: "color_photo", colorId: "green" },
    { id: "logo", kind: "logo", colorId: null },
    { id: "original", kind: "product_photo", colorId: null },
  ] as const;
  assert.equal(productPhoto([...assets]), "/api/assets/original");
  assert.equal(productPhoto([...assets], "green"), "/api/assets/green");
  assert.equal(productPhoto([...assets], "red"), undefined);
});

test("the scene card follows the same reference as the latest scene version", () => {
  const initial: SceneVersion = { v: 1, items: [], refJobId: null, note: "", createdAt: "" };
  const scene: Scene = { id: "room", name: "客厅", projectId: "product", outdoor: false, special: "", description: "", versions: [initial], updatedAt: "" };
  assert.equal(scenePhotoChoice(scene).photos?.[0].src, undefined);
  scene.versions = [{ ...initial, refJobId: "room-photo" }, { ...initial, v: 2 }];
  assert.equal(scenePhotoChoice(scene).photos?.[0].src, "/api/shorts/room-photo");
});
