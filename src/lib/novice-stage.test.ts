import assert from "node:assert/strict";
import test from "node:test";
import { BIKE_HOLDS, cleanFigures, estimateRig, figuresOf, KB002_RIG } from "@/lib/figures";
import { draftNoviceShots, noviceStory } from "@/lib/novice-draft";
import { NOVICE_AUTO_STAGE, noviceStageItems, noviceStageLayout } from "@/lib/novice-stage";
import { noviceMotionIssues, noviceStagePose } from "@/lib/novice-contact";
import { HOLD_OPTIONS, holdHasContact, holdPosture, naturalHold } from "@/lib/novice-holds";
import { blockingText } from "@/lib/shorts-blocking";
import { noviceActionKeys, NOVICE_ACTIONS } from "@/lib/novice-framing";
import { activeItems, newItem, presetScenes } from "@/lib/shorts-scenes";
import { productPresentation } from "@/lib/shorts-set";
import { gripCount, touchesSeat, unsupportedBalanceBike } from "@/lib/stage-rules";

test("novice hold variants are balanced across sizes, persist, and describe their actual contacts", () => {
  const cast = [{ id: "child", name: "Leo", kind: "child" as const, h: 1.02 }];
  for (const [length, height, width] of [[.70, .50, .35], [.78, .53, .36], [.82, .59, .40]]) {
    const rig = estimateRig(length, width, height, "balance");
    for (const variant of BIKE_HOLDS) {
      const [shot] = draftNoviceShots([{ beat: "开场画面", description: `Leo ${HOLD_OPTIONS[variant].label}。`, camera: "中景，固定机位", useSeconds: 5, caption: "" }], () => "holds");
      const layout = noviceStageLayout(shot, 0, { cast, offCamera: [], items: [], rig, rideKind: "balance", length, width, height, studio: false });
      const d = noviceStagePose(layout);
      const f = d.figures[0];
      const posture = holdPosture(f, rig);
      const tag = `${variant}/${length}: ${f.bikeHold}; ${JSON.stringify(posture)}`;
      const expected = variant === "push" && length === .82 ? "front" : variant;
      assert.equal(f.bikeHold, expected, tag);
      assert.ok(naturalHold(posture), tag);
      assert.ok(holdHasContact(f, d, rig), tag);
      assert.equal(noviceMotionIssues(layout, rig, [length, height, width]).overlap.size, 0, tag);
      assert.equal(cleanFigures([f])?.[0]?.bikeHold, expected, tag);
      assert.ok(blockingText(layout, rig, true, () => "Leo").split("\n")[0].includes(HOLD_OPTIONS[expected].en), tag);
    }
  }
});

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
    if (!layout.figures?.[0].onProduct) assert.equal(gripCount(layout.figures![0], noviceStagePose(layout), config.rig), 2);
    assert.deepEqual(productPresentation(layout, config.length, config.height, config.width), { safe: true, large: true });
    assert.equal(unsupportedBalanceBike({ ...layout, figures: figuresOf(layout), bikeYaw: layout.bikeYaw ?? 0, bikeLift: layout.bikeLift ?? 0, bikePitch: layout.bikePitch ?? 0, bikeRoll: layout.bikeRoll ?? 0, bikeGround: layout.bikeGround ?? 0 }, config.rig, []), "");
  }
  const wide = noviceStageLayout({ ...shots[0], camera: "全景，向左环绕" }, 0, config);
  assert.equal(wide.move.kind, "orbitL");
  const distance = (layout: typeof wide) => Math.hypot(...layout.camPos.map((x, i) => x - layout.lookAt[i]));
  assert.ok(distance(wide) > distance(layouts[0]));
  assert.deepEqual(productPresentation(wide, config.length, config.height, config.width), { safe: true, large: true });
});

test("custom stories stage the subject, posture and reachable contact rather than borrowing another shot's action", () => {
  const cast = [{ id: "child", name: "Lucia", kind: "child" as const, h: 1 },
    { id: "parent", name: "Maya", kind: "adult" as const, h: 1.68 }];
  const cfg = { cast, offCamera: [], items: [], rig: KB002_RIG,
    rideKind: "balance" as const, length: 0.8, width: 0.36, height: 0.6, studio: false };
  const story = [
    "Lucia 双手推车向前。", "Maya 蹲下扶住车座。", "Lucia 坐在地上看车。",
    "Lucia 骑车经过镜头。", "Maya 把车递给 Lucia，Lucia 站在车旁看车。",
  ];
  const shots = draftNoviceShots(story.map((description) => ({ beat: "小冲突", description, camera: "中景，固定机位", useSeconds: 5, caption: "" })), () => "custom");
  const scenes = shots.map((shot, i) => noviceStageLayout(shot, i, cfg));
  const stage = scenes.map(noviceStagePose);
  assert.equal(shots[0].beat, "遇到难题");
  assert.equal(gripCount(stage[0].figures[0], stage[0], cfg.rig), 2);
  assert.equal(touchesSeat(stage[1].figures[0], stage[1], cfg.rig), true);
  assert.equal(stage[1].figures[0].pose, "crouch");
  assert.equal(stage[2].figures[0].pose, "sit");
  assert.equal(stage[3].figures[0].onProduct, true);
  assert.equal(stage[4].figures.length, 2);
  assert.equal(gripCount(stage[4].figures.find((f) => f.memberId === "parent")!, stage[4], cfg.rig), 2);
  for (const layout of scenes) {
    const dims = [cfg.length, cfg.height, cfg.width] as const;
    assert.deepEqual([...noviceMotionIssues(layout, cfg.rig, dims).overlap], []);
    assert.deepEqual([...noviceMotionIssues(layout, cfg.rig, dims).lostGrip], []);
    for (const action of Object.keys(NOVICE_ACTIONS) as (keyof typeof NOVICE_ACTIONS)[]) {
      const testLayout = { ...layout, sceneMotion: [{ target: "product", keys: noviceActionKeys(action) }] };
      const problems = noviceMotionIssues(testLayout, cfg.rig, dims);
      assert.equal(problems.lostGrip.size, 0, `product ${action}: ${layout.figures?.[0]?.action}`);
      if (action === "still") assert.equal(problems.overlap.size, 0);
    }
  }
  const productOnly = noviceStageLayout({ ...shots[0], noviceCast: [] }, 0, cfg);
  assert.deepEqual(productOnly.figures, []);
  const twoPeople = noviceStageLayout({ ...shots[0], noviceCast: [{ id: "child", action: "坐在地上看车" }, { id: "parent", action: "蹲下扶住车座" }] }, 0, cfg);
  assert.deepEqual(twoPeople.figures?.map((f) => f.pose), ["sit", "crouch"]);
});
