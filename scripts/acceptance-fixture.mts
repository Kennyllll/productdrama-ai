import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { getDb } from "../src/lib/db";
import { addAsset, createProject, getProduct, saveProduct } from "../src/lib/repo";
import { addColor } from "../src/lib/model-repo";
import { listFamilies, portraitPath, updateMember } from "../src/lib/families-repo";
import { DAILY, filmerId } from "../src/lib/families";
import { createScene, addVersion, saveScene } from "../src/lib/shorts-scenes-repo";
import { newItem, occasionRule, presetScenes } from "../src/lib/shorts-scenes";
import { createShortVideo, getShortVideo, insertJob, saveJobOutput, updateJob } from "../src/lib/shorts-repo";
import { productPresentation } from "../src/lib/shorts-set";
import { figuresOf } from "../src/lib/figures";
import { noviceStageConfig } from "../src/lib/novice-stage-repo";
import { unsupportedBalanceBike } from "../src/lib/stage-rules";
import { hasChineseSpeech } from "../src/lib/short-speech";

const [mode, videoId, familyId] = process.argv.slice(2);
if (mode === "verify") {
  const video = getShortVideo(videoId)!;
  const family = listFamilies().find((f) => f.id === familyId)!;
  const { length, width, height, rig } = noviceStageConfig(video);
  assert.equal(video.shots.length, 3);
  for (const shot of video.shots) {
    const l = shot.layout!;
    assert.equal(l.source, "已自动摆好");
    assert.deepEqual(productPresentation(l, length, height, width), { safe: true, large: true }, shot.beat);
    const figures = figuresOf(l);
    assert.equal(figures.length, 1);
    assert.notEqual(figures[0].memberId, filmerId(video, shot, family.members));
    assert.equal(unsupportedBalanceBike({ ...l, figures, bikeYaw: l.bikeYaw ?? 0, bikePitch: l.bikePitch ?? 0,
      bikeRoll: l.bikeRoll ?? 0, bikeLift: l.bikeLift ?? 0, bikeGround: l.bikeGround ?? 0 }, rig, []), "");
    assert.equal(hasChineseSpeech(shot.motionPrompt), false);
  }
  assert.ok(figuresOf(video.shots[1].layout!)[0].onProduct);
  assert.equal(video.shots[2].camera, "全景，向左环绕");
  assert.equal(video.shots[2].layout?.move?.kind, "orbitL");
  assert.ok(video.shots.some((s) => s.motionPrompt.includes("Want to see this?")));
} else if (mode === "saved") {
  const v = getShortVideo(videoId)!;
  assert.ok(v.shots[0].compFile);
  assert.ok(["draft", "comp_ok"].includes(v.shots[0].stage));
  assert.equal((getDb().prepare("SELECT count(*) AS n FROM gen_jobs WHERE video_id = ?").get(videoId) as { n: number }).n, 0);
  assert.equal((getDb().prepare("SELECT count(*) AS n FROM ledger").get() as { n: number }).n, 0);
} else {
  const fixture = (color: string, bg: string) => sharp({ create: { width: 1600, height: 1100, channels: 3, background: bg } })
    .composite([{ input: Buffer.from(`<svg width="1600" height="1100"><circle cx="810" cy="500" r="330" fill="${color}"/><rect x="570" y="470" width="480" height="90" rx="45" fill="#fff"/></svg>`) }]).png().toBuffer();
  const plain = await fixture("#26a69a", "#e8f5e9");
  const birthday = await fixture("#ef657c", "#fff0bd");
  const project = createProject("验收平衡车", "", "product");
  const product = getProduct(project)!;
  saveProduct(project, { ...product, category: "平衡车", rideKind: "balance",
    bible: product.bible.map((field) => field.key === "size" ? { ...field, value: "80 × 36 × 60 cm" } : field) });
  const color = addColor(project, "青绿色");
  for (const angle of ["front", "left", "right"]) addAsset({ projectId: project, kind: "product_photo", angle, originalName: "fixture.png", bytes: plain, mime: "image/png", ext: "png" });
  addAsset({ projectId: project, kind: "color_photo", colorId: color.id, angle: "front", originalName: "fixture.png", bytes: plain, mime: "image/png", ext: "png" });
  const family = listFamilies()[0];
  const member = family.members[0];
  const file = "acceptance.png";
  const portrait = portraitPath(family.id, { file });
  fs.mkdirSync(path.dirname(portrait), { recursive: true });
  fs.writeFileSync(portrait, plain);
  updateMember(family.id, member.id, (m) => { m.portraits = { [DAILY]: { file, look: m.look.en, wear: "", usd: 0, at: new Date().toISOString() } }; });
  const source = createShortVideo(project, "验收场地素材", "pov-gift");
  const room = presetScenes()[0];
  const scene = createScene(project, { ...room, items: [...room.items, newItem("balloon", 0, 2, "birthday")] });
  createScene(project, { ...room, name: "客厅 2" });
  const [baseId, holidayId] = ["none", "birthday"].map((theme) => {
    const j = insertJob({ projectId: project, videoId: source, shotId: theme, kind: "scene", model: "fixture", input: { prompt: occasionRule(theme) },
      paramsHash: theme, seconds: 0, estUsd: 0, reason: "fixture" });
    saveJobOutput(j, theme === "none" ? plain : birthday, "png", "image/png");
    updateJob(j.id, { status: "completed" });
    return j.id;
  });
  scene.versions[0].refJobId = baseId;
  addVersion(scene, scene.versions[0].items, "生日验收素材").refJobId = holidayId;
  saveScene(scene);
  getDb().prepare("INSERT INTO settings (key, value) VALUES ('higgsfield', ?)").run(JSON.stringify({ keyId: "fixture", secret: "fixture" }));
  console.log(JSON.stringify({ project, color: color.id, family: family.id, scene: scene.id, baseId, holidayId }));
}
