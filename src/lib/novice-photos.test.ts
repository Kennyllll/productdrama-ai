import assert from "node:assert/strict";
import test from "node:test";
import { DAILY, PRESET_FAMILIES } from "./families";
import { familyPhotoChoice, frameMember, productPhoto, scenePhotoChoices } from "./novice-photos";
import { autoLayout } from "./shorts-set";
import { occasionRule, scenePhotoTheme } from "./shorts-scenes";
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
  const missing = familyPhotoChoice({ ...family, id: "family", updatedAt: "", members: [
    { ...first, portraits: { [DAILY]: approved, halloween: { ...approved, file: "other.jpg" } } },
    second,
  ] }, (file) => file === "other.jpg", (id) => id === second.id ? "/api/shorts/frame" : undefined);
  assert.equal(missing.photos?.[0].src, "/api/family-portraits/family/other.jpg");
  assert.deepEqual(missing.photos?.[1], { id: second.id, label: second.name, src: "/api/shorts/frame", note: "已有镜头画面" });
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
  const reference = (id: string) => id === "room-photo" ? "/api/shorts/room-photo" : undefined;
  assert.equal(scenePhotoChoices([scene], reference, () => undefined)[0].photos?.[0].src, undefined);
  scene.versions = [{ ...initial, refJobId: "room-photo" }, { ...initial, v: 2, refJobId: "missing" }];
  assert.equal(scenePhotoChoices([scene], reference, () => "/api/shorts/frame")[0].photos?.[0].src, "/api/shorts/room-photo");
});

test("scene cards collapse numbered and template copies without changing their IDs", () => {
  const scene = (id: string, name: string, refJobId: string | null = null): Scene => ({
    id, name, projectId: "product", outdoor: false, special: "", description: "", updatedAt: "",
    versions: [{ v: 1, items: [], refJobId, note: "", createdAt: "" }],
  });
  const scenes = [scene("copy", "客厅（送礼）", "ref"), scene("original", "客厅"), scene("newer", "客厅 2"), scene("studio", "摄影棚（北区）")];
  const choices = scenePhotoChoices(scenes, (id) => `/api/shorts/${id}`, (id) => id === "studio" ? "/api/shorts/frame" : undefined);
  assert.deepEqual(choices.map(({ id, label, aliases }) => ({ id, label, aliases })), [
    { id: "original", label: "客厅", aliases: ["copy", "newer"] },
    { id: "studio", label: "摄影棚（北区）", aliases: [] },
  ]);
  assert.deepEqual(choices.map((c) => [c.photos?.[0].src, c.photos?.[0].note]), [
    ["/api/shorts/ref", "同类场地参考"], ["/api/shorts/frame", "已有镜头画面"],
  ]);
  assert.equal(scenePhotoChoices([scenes[1]], () => undefined, () => undefined)[0].photos?.[0].src, undefined);
});

test("birthday versions and campaign copies cannot replace a plain living-room photo", () => {
  const base = { id: "room", name: "客厅", projectId: "product", outdoor: false, special: "", description: "", updatedAt: "" };
  const version = { items: [], note: "", createdAt: "" };
  const scenes = [
    { ...base, versions: [{ ...version, v: 3, refJobId: "plain" }, { ...version, v: 4, refJobId: "birthday" }] },
    { ...base, id: "copy", name: "客厅（送礼）", versions: [{ ...version, v: 1, refJobId: "unlabelled" }] },
  ];
  const prompts: Record<string, string> = { plain: "Location: 客厅. No holiday decorations.", birthday: occasionRule("birthday"), unlabelled: "Living room." };
  const reference = (id: string, theme: string) => scenePhotoTheme(prompts[id]) === theme ? id : undefined;
  const [card] = scenePhotoChoices(scenes, reference, () => undefined, ["birthday", "christmas"]);
  assert.equal(card.photos?.[0].src, "plain");
  assert.equal(card.occasionPhotos?.birthday.src, "birthday");
  assert.equal(card.occasionPhotos?.christmas, undefined);
  const [missing] = scenePhotoChoices(scenes, (id, theme) => id === "plain" ? undefined : reference(id, theme), () => undefined, ["birthday"]);
  assert.equal(missing.photos?.[0].src, undefined);
});

test("a fallback cast photo requires a verified current first frame and one identified member", () => {
  const video = { families: { 1: "family" } };
  const figure = { id: "figure", memberId: "ryan", kind: "adult", pose: "stand", onProduct: false, dx: 0, dy: 0, yaw: 0 } as const;
  const layout = { ...autoLayout({ camera: "", description: "" }, 0), figures: [figure] };
  const shot = { layout, frameJobId: "frame", frameCheck: { jobId: "frame", pass: true, issues: [], at: "" } };
  assert.deepEqual(frameMember(video, shot), { familyId: "family", memberId: "ryan" });
  assert.equal(frameMember(video, { ...shot, frameJobId: "new" }), undefined);
  assert.equal(frameMember(video, { ...shot, layout: { ...layout, figures: [figure, { ...figure, memberId: "leo" }] } }), undefined);
});
