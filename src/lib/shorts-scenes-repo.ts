// 场地库的本机存储：所有产品共用（TC003、KB002 用同一个「前院」，背景一致）；每次修改存成新版本。
import "server-only";
import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { boxItem, cleanItems, findTheme, newItem, presetScenes, sceneBounds, themeDecor, type Scene, type SceneItem, type SceneVersion, type ShotScene } from "@/lib/shorts-scenes";
import { SET_ROOMS } from "@/lib/shorts-set";
import type { ShortVideo } from "@/lib/shorts";
import { listLocalProjects } from "@/lib/repo";
import { listShortVideos } from "@/lib/shorts-repo";

const now = () => new Date().toISOString();
let ready = false;

function db() {
  const d = getDb();
  if (!ready) {
    d.exec(`CREATE TABLE IF NOT EXISTS short_scenes (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      data TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS short_scenes_project ON short_scenes(project_id, created_at);
    CREATE TABLE IF NOT EXISTS scene_library (
      id TEXT PRIMARY KEY,
      project_id TEXT,
      data TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`);
    ready = true;
    migrateShared(d);
  }
  return d;
}

type Row = { id: string; project_id: string; data: string; updated_at: string };
const toScene = (r: Row): Scene => ({ ...(JSON.parse(r.data) as Omit<Scene, "id" | "projectId" | "updatedAt">), id: r.id, projectId: r.project_id, updatedAt: r.updated_at });

/** 同名、没改过（只有 1 个版本、没定场地照片）、摆设一样的场地算同一个 */
const dupKey = (data: string) => {
  const d = JSON.parse(data) as { name: string; versions: SceneVersion[] };
  return d.versions.length === 1 && !d.versions[0].refJobId ? `${d.name}\n${JSON.stringify(d.versions[0].items.map(({ id: _i, ...x }) => (void _i, x)))}` : null;
};

/** 旧数据按产品各存一套场地：搬进共用场地库，各产品一模一样没改过的预设合成一个，镜头改指向合并后的那个 */
function migrateShared(d: ReturnType<typeof getDb>) {
  if ((d.prepare("SELECT COUNT(*) AS n FROM scene_library").get() as { n: number }).n) return;
  const rows = d.prepare("SELECT * FROM short_scenes ORDER BY created_at, rowid").all() as (Row & { created_at: string })[];
  if (!rows.length) return;
  const keep = new Map<string, string>();
  const remap = new Map<string, string>();
  const names = new Set<string>();
  const ins = d.prepare("INSERT INTO scene_library (id, project_id, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)");
  d.transaction(() => {
    for (const r of rows) {
      const k = dupKey(r.data);
      const same = k ? keep.get(k) : undefined;
      if (same) {
        remap.set(r.id, same);
        continue;
      }
      if (k) keep.set(k, r.id);
      // 两个产品各改过的同名场地都留着：后来的加个编号，选场地时分得清
      const data = JSON.parse(r.data) as { name: string };
      for (let n = 2; names.has(data.name); n++) data.name = `${data.name.replace(/ \d+$/, "")} ${n}`;
      names.add(data.name);
      ins.run(r.id, r.project_id, JSON.stringify(data), r.created_at, r.updated_at);
    }
    if (!remap.size) return;
    const upd = d.prepare("UPDATE short_videos SET data = ? WHERE id = ?");
    for (const v of d.prepare("SELECT id, data FROM short_videos").all() as { id: string; data: string }[]) {
      const data = JSON.parse(v.data) as { shots?: { scene?: { id: string; v: number } }[] };
      let changed = false;
      for (const s of data.shots ?? [])
        if (s.scene && remap.has(s.scene.id)) {
          s.scene = { ...s.scene, id: remap.get(s.scene.id)!, v: 1 };
          changed = true;
        }
      if (changed) upd.run(JSON.stringify(data), v.id);
    }
  })();
}

/** 共用场地库里的全部场地（参数留着兼容旧调用，不再按产品筛） */
export function listScenes(_projectId?: string): Scene[] {
  void _projectId;
  return (db().prepare("SELECT * FROM scene_library ORDER BY created_at, rowid").all() as Row[]).map(toScene);
}

export function getScene(id: string): Scene | null {
  const r = db().prepare("SELECT * FROM scene_library WHERE id = ?").get(id) as Row | undefined;
  return r ? toScene(r) : null;
}

export function saveScene(s: Scene) {
  const { id, projectId, updatedAt: _u, ...data } = s;
  void _u;
  void projectId;
  db().prepare("UPDATE scene_library SET data = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(data), now(), id);
}

export function createScene(projectId: string, init: { name: string; description: string; special?: string; outdoor: boolean; items: SceneItem[]; note?: string }, extra: SceneVersion[] = []): Scene {
  // 库里已有同名、摆设一样的场地（比如同一个模板用到第二个产品上）：直接共用，不再复制一份
  const k = dupKey(JSON.stringify({ name: init.name.slice(0, 40), versions: [{ items: cleanItems(init.items), refJobId: null }] }));
  const same = !extra.length && k ? listScenes().find((x) => dupKey(JSON.stringify(x)) === k) : undefined;
  if (same) return same;
  const id = randomUUID();
  const t = now();
  const versions: SceneVersion[] = [{ v: 1, items: cleanItems(init.items), refJobId: null, note: init.note ?? "新建", createdAt: t }, ...extra];
  const data = { name: init.name.slice(0, 40), description: init.description.slice(0, 400), special: (init.special ?? "").slice(0, 600), outdoor: init.outdoor, versions };
  db().prepare("INSERT INTO scene_library (id, project_id, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(id, projectId, JSON.stringify(data), t, t);
  return getScene(id)!;
}

/** 存成新版本（旧版本保留，已锁定的镜头继续用旧版） */
export function addVersion(s: Scene, items: SceneItem[], note: string): SceneVersion {
  const last = s.versions[s.versions.length - 1];
  const ver: SceneVersion = { v: last.v + 1, items: cleanItems(items), refJobId: last.refJobId, refFromV: last.refJobId ? (last.refFromV ?? last.v) : undefined, note: note.slice(0, 200), createdAt: now() };
  s.versions.push(ver);
  saveScene(s);
  return ver;
}

export const latest = (s: Scene) => s.versions[s.versions.length - 1];
export const versionOf = (s: Scene, v: number) => s.versions.find((x) => x.v === v) ?? latest(s);

/**
 * 第一次打开场地库：放入起始场地；旧视频（整条一个 room 预设）迁移成「场地 + 版本 + 主题」，
 * 旧灰盒原样存成 v1，已确认 / 已采用的镜头绑定 v1，画面和 3D 构图对得上。
 */
export function ensureScenes(projectId: string, videos: ShortVideo[]): Scene[] {
  let scenes = listScenes(projectId);
  if (!scenes.length) {
    const legacy = new Set(videos.filter((v) => v.shots.some((s) => !s.scene)).map((v) => (v.room === "xmas-living" ? "living" : v.room)));
    for (const p of presetScenes()) {
      const old = SET_ROOMS.find((r) => r.label === p.name || (p.name.startsWith("车道") && r.id === "driveway") || (p.name.startsWith("公园") && r.id === "park"));
      if (old && legacy.has(old.id)) {
        // v1 = 旧灰盒（圣诞树和礼物拆进圣诞主题层），v2 = 有形状的家具
        const xmas = SET_ROOMS.find((r) => r.id === "xmas-living")!;
        const boxes = old.id === "living" ? [...xmas.props.slice(0, 6).map((b) => boxItem(b)), ...xmas.props.slice(6).map((b) => boxItem(b, "box", "christmas"))] : old.props.map((b) => boxItem(b));
        const v2items = [...p.items, ...themeDecor("christmas", p.items, p.outdoor)];
        createScene(projectId, { ...p, items: boxes, note: "旧版灰盒（迁移）" }, [{ v: 2, items: cleanItems(v2items), refJobId: null, note: "升级为有形状的家具", createdAt: now() }]);
      } else {
        createScene(projectId, { ...p, items: [...p.items, ...themeDecor("christmas", p.items, p.outdoor)] });
      }
    }
    scenes = listScenes(projectId);
  }
  // 早期预设室内只有三面墙（南面空着）：机位朝南时会拍到房外。没被镜头用过的预设版本补上南墙
  // 场地共用：别的产品的镜头用过的版本也不能动
  const used = new Set<string>();
  for (const v of [...videos, ...listLocalProjects().filter((p) => p.id !== projectId).flatMap((p) => listShortVideos(p.id))])
    for (const s of v.shots) {
      const sh = s.scene ?? legacyShotScene(scenes, v.room);
      used.add(`${sh.id}:${sh.v}`);
    }
  for (const sc of scenes) {
    if (sc.outdoor) continue;
    let changed = false;
    for (const ver of sc.versions) {
      const ws = ver.items.filter((i) => i.type === "wall");
      if (used.has(`${sc.id}:${ver.v}`) || ws.length !== 3 || !(ver.note === "升级为有形状的家具" || ver.note === "新建")) continue;
      const b = sceneBounds(ver.items);
      ver.items.push({ ...newItem("wall", (b.x0 + b.x1) / 2, b.y0 - 0.05), w: b.x1 - b.x0, rgb: [...ws[0].rgb] });
      changed = true;
    }
    if (changed) saveScene(sc);
  }
  return scenes;
}

/** 旧视频的镜头没有绑定场地：按旧 room 预设绑定到迁移来的 v1 */
export function legacyShotScene(scenes: Scene[], room: string, theme?: string): ShotScene {
  const label = room === "xmas-living" || room === "living" ? "客厅" : room === "kids-room" ? "儿童房" : room === "driveway" ? "车道 / 前院" : "公园小路";
  const s = scenes.find((x) => x.name === label) ?? scenes[0];
  return { id: s.id, v: s.versions[0].v, theme: theme ?? (room === "xmas-living" ? "christmas" : "none") };
}

/** 场地某版本 + 节日：预设节日在这个版本里还没有装饰层，就自动摆一套，存成新版本 */
export function themedScene(sc: Scene, v: number, theme: string, themeText?: string): ShotScene {
  const t = findTheme(theme).id;
  let ver = versionOf(sc, v);
  if (t !== "none" && t !== "custom" && !ver.items.some((i) => i.theme === t)) ver = addVersion(sc, [...ver.items, ...themeDecor(t, ver.items, sc.outdoor)], `加入${findTheme(t).label}装饰`);
  return { id: sc.id, v: ver.v, theme: t, ...(t === "custom" ? { themeText: (themeText ?? "").slice(0, 300) } : {}) };
}
