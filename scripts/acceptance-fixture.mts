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
import { addLedgerEntry, createShortVideo, finalPath, getShortVideo, getShortVideoAny, insertJob, listNoviceShortVideos, listShortVideos, saveJobOutput, saveShortVideo, updateJob } from "../src/lib/shorts-repo";
import { draftNoviceShots } from "../src/lib/novice-draft";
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
} else if (mode === "library") {
  const expert = listShortVideos(videoId);
  assert.ok(expert.some((v) => v.title === "场地补图 · 客厅 · none"));
  const rows = getDb().prepare("SELECT title, record_kind FROM short_videos WHERE record_kind <> 'user' ORDER BY record_kind").all();
  assert.deepEqual(rows, [{ title: "场地补图 · 客厅 · none", record_kind: "scene_asset" }, { title: "验收场地素材", record_kind: "test" }]);
  assert.deepEqual(listNoviceShortVideos(videoId).map(({ video, archived }) => [video.title, archived]), [["周末骑车", false], ["客厅试骑", false]]);
} else if (mode === "seed-delete") {
  const v = getShortVideo(videoId)!;
  addLedgerEntry({ projectId: v.projectId, videoId, shotCode: v.title, kind: "video", model: "fixture", usd: 0.1, note: "验收模拟账本" });
} else if (mode === "verify-delete") {
  const v = getShortVideoAny(videoId)!;
  assert.equal(getShortVideo(videoId), null);
  assert.ok(!listShortVideos(v.projectId).some((item) => item.id === v.id));
  assert.ok(!listNoviceShortVideos(v.projectId).some((item) => item.video.id === v.id));
  assert.equal(fs.readFileSync(finalPath(v), "utf8"), "fixture");
  assert.deepEqual(getDb().prepare("SELECT usd FROM ledger WHERE short_video_id = ?").all(videoId), [{ usd: 0.1 }]);
} else if (mode === "long-library") {
  for (let i = 1; i <= 12; i++) {
    const title = `骑行练习 · ${i}`;
    const id = createShortVideo(videoId, title, "pov-gift");
    const v = getShortVideo(id)!;
    v.shots = draftNoviceShots([{ beat: "骑车", description: "骑车经过客厅。", useSeconds: 4, caption: "" }], () => "shot");
    saveShortVideo(v);
    createProject(`验收产品 ${i}`, "", "product");
  }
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
  const backfill = createShortVideo(project, "场地补图 · 客厅 · none", "pov-gift", { theme: "none" });
  const room = presetScenes()[0];
  const scene = createScene(project, { ...room, items: [...room.items, newItem("balloon", 0, 2, "birthday")] });
  createScene(project, { ...room, name: "客厅 2" });
  const [baseId, holidayId] = ["none", "birthday"].map((theme) => {
    const j = insertJob({ projectId: project, videoId: theme === "none" ? backfill : source, shotId: theme, kind: "scene",
      model: theme === "none" ? "marketing-studio/image/sunburst" : "fixture", input: { prompt: occasionRule(theme) },
      paramsHash: theme, seconds: 0, estUsd: 0, reason: theme === "none" ? "补齐空场地参考图 · venue-backfill-ui13" : "fixture" });
    saveJobOutput(j, theme === "none" ? plain : birthday, "png", "image/png");
    updateJob(j.id, { status: "completed" });
    return j.id;
  });
  scene.versions[0].refJobId = baseId;
  addVersion(scene, scene.versions[0].items, "生日验收素材").refJobId = holidayId;
  saveScene(scene);
  const db = getDb();
  const create = (title: string, date: string) => {
    const id = createShortVideo(project, title, "pov-gift");
    const video = getShortVideo(id)!;
    video.shots = draftNoviceShots([{ beat: "骑车", description: "骑车经过客厅。", useSeconds: 4, caption: "" }], () => "shot");
    saveShortVideo(video);
    db.prepare("UPDATE short_videos SET updated_at = ? WHERE id = ?").run(date, id);
    return video;
  };
  const finished = create("客厅试骑", "2026-05-12T09:00:00.000Z");
  const output = finalPath(finished);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, "fixture");
  create("周末骑车", "2026-06-12T09:00:00.000Z");
  const test = create("模拟镜头草稿", "2026-06-15T09:00:00.000Z");
  const testJob = insertJob({ projectId: project, videoId: test.id, shotId: "shot", kind: "frame", model: "fixture", input: { prompt: "fixture" },
    paramsHash: "test", seconds: 0, estUsd: 0, reason: "fixture" });
  db.prepare("UPDATE gen_jobs SET is_test = 1 WHERE id = ?").run(testJob.id);
  createShortVideo(project, "空白草稿", "pov-gift");
  db.exec("ALTER TABLE short_videos DROP COLUMN record_kind; ALTER TABLE short_videos DROP COLUMN archived_at");
  getDb().prepare("INSERT INTO settings (key, value) VALUES ('higgsfield', ?)").run(JSON.stringify({ keyId: "fixture", secret: "fixture" }));
  console.log(JSON.stringify({ project, color: color.id, family: family.id, scene: scene.id, baseId, holidayId, finished: finished.id }));
}
