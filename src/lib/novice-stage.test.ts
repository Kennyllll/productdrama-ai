import assert from "node:assert/strict";
import test from "node:test";
import { figuresOf, KB002_RIG } from "@/lib/figures";
import { draftNoviceShots, noviceStory } from "@/lib/novice-draft";
import { NOVICE_AUTO_STAGE, noviceStageItems, noviceStageLayout } from "@/lib/novice-stage";
import { activeItems, newItem, presetScenes } from "@/lib/shorts-scenes";
import { productPresentation } from "@/lib/shorts-set";
import { unsupportedBalanceBike } from "@/lib/stage-rules";

test("novice staging hides generic toys without removing furniture or authored props from the scene", () => {
  const { items } = presetScenes()[0];
  const toy = items.find((item) => item.type === "toy")!;
  const authored = { ...newItem("toy"), note: "书架上的玩具火车" };
  const balloon = newItem("balloon", 0, 1, "birthday");
  const scene = [...items, authored, balloon];
  assert.deepEqual(noviceStageItems(scene, "none", "Lucia 扶住车把").map((item) => item.id),
    [...items.filter((item) => item.id !== toy.id), authored].map((item) => item.id));
  assert.ok(activeItems(scene, "none").includes(toy));
  assert.ok(noviceStageItems(scene, "none", "Lucia 捡起皮球").includes(toy));
  assert.ok(noviceStageItems(scene, "birthday", "Lucia 扶住车把").includes(balloon));
});

test("auto stage uses the story's named child, support pose, camera intent and product dimensions", () => {
  const story = noviceStory({ style: "pov-gift", product: "Bike", place: "前院", actor: "Maya", rides: true, brief: "", alternate: false });
  const shots = draftNoviceShots(story, () => "shot");
  const config = { cast: [{ id: "child", name: "Maya", kind: "child" as const, h: 1 }], offCamera: [], items: [],
    rig: KB002_RIG, rideKind: "balance" as const, length: 0.8, width: 0.36, height: 0.6, studio: false };
  const layouts = shots.map((s, i) => noviceStageLayout(s, i, config));
  assert.deepEqual(layouts.map(l => l.move.kind), ["push", "static", "orbitR"]);
  assert.deepEqual(layouts.map(l => figuresOf(l)[0]?.memberId), ["child", "child", "child"]);
  assert.deepEqual(layouts.map(l => figuresOf(l)[0]?.pose), ["hold", "ride", "hold"]);
  assert.ok(layouts[1].sceneMotion.some((track) => track.target === "product"));
  for (const layout of layouts) {
    assert.equal(layout.source, NOVICE_AUTO_STAGE);
    assert.deepEqual(productPresentation(layout, config.length, config.height, config.width), { safe: true, large: true });
    assert.equal(unsupportedBalanceBike({ ...layout, figures: figuresOf(layout), bikeYaw: layout.bikeYaw ?? 0, bikeLift: layout.bikeLift ?? 0, bikePitch: layout.bikePitch ?? 0, bikeRoll: layout.bikeRoll ?? 0, bikeGround: layout.bikeGround ?? 0 }, config.rig, []), "");
  }
  const wide = noviceStageLayout({ ...shots[0], camera: "全景，向左环绕" }, 0, config);
  assert.equal(wide.move.kind, "orbitL");
  const distance = (layout: typeof wide) => Math.hypot(...layout.camPos.map((x, i) => x - layout.lookAt[i]));
  assert.ok(distance(wide) > distance(layouts[0]));
  assert.deepEqual(productPresentation(wide, config.length, config.height, config.width), { safe: true, large: true });
});
