import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { getDb } from "../src/lib/db";
import { addAsset, createProject, getProduct, saveProduct } from "../src/lib/repo";
import { addColor, addProductModel } from "../src/lib/model-repo";
import { saveRig } from "../src/lib/product-rig-repo";
import { listFamilies, portraitPath, updateMember } from "../src/lib/families-repo";
import { DAILY, filmerId } from "../src/lib/families";
import { createScene, addVersion, saveScene } from "../src/lib/shorts-scenes-repo";
import { newItem, occasionRule, presetScenes } from "../src/lib/shorts-scenes";
import { addLedgerEntry, createShortVideo, finalPath, getShortVideo, getShortVideoAny, insertJob, listNoviceShortVideos, listShortVideos, saveJobOutput, saveShortVideo, updateJob, videoDir } from "../src/lib/shorts-repo";
import { draftNoviceShots } from "../src/lib/novice-draft";
import { MOVES, productPresentation } from "../src/lib/shorts-set";
import { BIKE_HOLDS, figuresOf } from "../src/lib/figures";
import { noviceStageConfig } from "../src/lib/novice-stage-repo";
import { noviceMissingContact, noviceMotionIssues, noviceStagePose } from "../src/lib/novice-contact";
import { noviceStageLayout } from "../src/lib/novice-stage";
import { HOLD_OPTIONS, holdHasContact, holdPosture, naturalHold } from "../src/lib/novice-holds";
import { NOVICE_ACTIONS, noviceActionKeys } from "../src/lib/novice-framing";
import { gripCount, unsupportedBalanceBike } from "../src/lib/stage-rules";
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
    assert.deepEqual(noviceMotionIssues(l, rig, [length, height, width]), { overlap: new Set(), lostGrip: new Set() });
    if (!figures[0].onProduct) assert.equal(gripCount(figures[0], noviceStagePose(l), rig), 2);
    assert.notEqual(figures[0].memberId, filmerId(video, shot, family.members));
    assert.equal(unsupportedBalanceBike({ ...l, figures, bikeYaw: l.bikeYaw ?? 0, bikePitch: l.bikePitch ?? 0,
      bikeRoll: l.bikeRoll ?? 0, bikeLift: l.bikeLift ?? 0, bikeGround: l.bikeGround ?? 0 }, rig, []), "");
    assert.equal(hasChineseSpeech(shot.motionPrompt), false);
  }
  assert.ok(figuresOf(video.shots[1].layout!)[0].onProduct);
  assert.equal(video.shots[2].camera, "全景，向左环绕");
  assert.equal(video.shots[2].layout?.move?.kind, "orbitL");
  assert.ok(video.shots.some((s) => s.motionPrompt.includes("Want to see this?")));
  if (process.env.PD_ACCEPTANCE_KB002_GLB) {
    const cfg = noviceStageConfig(video);
    assert.ok(cfg.model);
    assert.ok(Math.abs(cfg.height - 0.529) < 0.002, "uses GLB height rather than the 0.60 m catalog fallback");
    const cast = [{ id: "child", name: "Leo", kind: "child" as const, h: 1 }];
    const storyActions = ["站在车旁看车", "蹲在车旁看车", "坐在地上看车", "双手扶住车把", "蹲下扶住车座", "推车向前", "骑车经过镜头"];
    let cases = 0;
    for (const description of storyActions) for (const move of MOVES) {
      const l = noviceStageLayout({ ...video.shots[0], description: `Leo ${description}`, camera: `中景，${move.label}` }, 0,
        { ...cfg, cast, offCamera: [], items: [], studio: false });
      assert.equal(l.move?.kind, move.id);
      const dims = [cfg.length, cfg.height, cfg.width] as const;
      assert.equal(noviceMissingContact(l, cfg.rig), false, description);
      assert.equal(noviceMotionIssues(l, cfg.rig, dims).overlap.size, 0, description);
      for (const person of Object.keys(NOVICE_ACTIONS) as (keyof typeof NOVICE_ACTIONS)[]) {
        for (const product of Object.keys(NOVICE_ACTIONS) as (keyof typeof NOVICE_ACTIONS)[]) {
          const personKeys = noviceActionKeys(person);
          const productKeys = noviceActionKeys(product);
          const sceneMotion = [
            ...(personKeys.length ? [{ target: `figure:${figuresOf(l)[0].id}`, keys: personKeys }] : []),
            ...(productKeys.length ? [{ target: "product", keys: productKeys }] : []),
          ];
          const issues = noviceMotionIssues({ ...l, sceneMotion }, cfg.rig, dims);
          if (person === "still") {
            assert.equal(issues.lostGrip.size + issues.overlap.size, 0, description);
          }
          if (person === "slide" && product === "still" && description === "双手扶住车把") assert.equal(issues.lostGrip.size, 1);
          cases++;
        }
      }
    }
    assert.equal(cases, 504);
  }
} else if (mode === "hold-variants") {
  const v = getShortVideo(videoId)!;
  const cfg = noviceStageConfig(v);
  assert.ok(cfg.model && Math.abs(cfg.height - .529) < .002, "real KB002 GLB height");
  const cast = [{ id: "child", name: "Leo", kind: "child" as const, h: 1.02 }];
  let cases = 0;
  for (const scale of [.9, 1, 1.1]) {
    const dims = [cfg.length * scale, cfg.height * scale, cfg.width * scale] as const;
    const [length, height, width] = dims;
    const rig = { seatBack: cfg.rig.seatBack * scale, seatY: cfg.rig.seatY * scale,
      gripX: cfg.rig.gripX * scale, gripY: cfg.rig.gripY * scale, gripFwd: cfg.rig.gripFwd * scale,
      footX: cfg.rig.footX * scale, footFwd: cfg.rig.footFwd * scale };
    for (const variant of BIKE_HOLDS) {
      const l = noviceStageLayout({ ...v.shots[0], description: `Leo ${HOLD_OPTIONS[variant].label}`, noviceCast: undefined }, 0,
        { ...cfg, length, height, width, rig, cast, offCamera: [], items: [], studio: false });
      const d = noviceStagePose(l);
      const f = d.figures[0];
      const posture = holdPosture(f, rig);
      const tag = `${variant} × ${scale}: ${f.bikeHold}; ${JSON.stringify(posture)}`;
      assert.equal(f.bikeHold, variant, tag);
      assert.ok(naturalHold(posture) && holdHasContact(f, d, rig), tag);
      assert.deepEqual(noviceMotionIssues(l, rig, dims), { overlap: new Set(), lostGrip: new Set() }, tag);
      cases++;
    }
  }
  assert.equal(cases, 12);
} else if (mode === "legacy-auto" || mode === "legacy-manual") {
  const v = getShortVideo(videoId)!;
  const s = v.shots[1];
  const holding = v.shots[2];
  const l = holding.layout!;
  s.description = holding.description;
  s.camera = holding.camera;
  s.beat = "小冲突";
  s.compFile = `comp-${s.id}.png`;
  fs.mkdirSync(videoDir(v.projectId, v.id), { recursive: true });
  await sharp({ create: { width: 90, height: 160, channels: 3, background: "#fff" } }).png()
    .toFile(path.join(videoDir(v.projectId, v.id), s.compFile));
  s.layout = { ...l, source: mode === "legacy-manual" ? "手动调整（验收）" : "按分镜自动摆的起始机位",
    figures: figuresOf(l).map((f) => ({ ...f, pose: "hold", custom: undefined })) };
  const { rig } = noviceStageConfig(v);
  assert.equal(gripCount(figuresOf(s.layout)[0], noviceStagePose(s.layout), rig), 0);
  assert.equal(noviceMissingContact(s.layout, rig), true);
  saveShortVideo(v);
  console.log(JSON.stringify([l.camPos, l.lookAt, l.lens, l.cameraPath]));
} else if (mode === "legacy-fixed") {
  const v = getShortVideo(videoId)!;
  const { layout } = v.shots[1];
  assert.ok(layout);
  const { rig } = noviceStageConfig(v);
  assert.equal(gripCount(figuresOf(layout)[0], noviceStagePose(layout), rig), 2);
  console.log(JSON.stringify([layout.camPos, layout.lookAt, layout.lens, layout.cameraPath]));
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
  const glb = process.env.PD_ACCEPTANCE_KB002_GLB;
  if (glb) {
    const model = addProductModel({ projectId: project, originalName: "KB002.glb", bytes: fs.readFileSync(glb) });
    saveRig(model.id, { seatBack: 0.09, seatY: 0.398, gripX: 0.155, gripY: 0.51, gripFwd: 0.14, footX: 0.11, footFwd: -0.03 });
  }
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
