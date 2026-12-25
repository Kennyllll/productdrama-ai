import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import sharp from "sharp";

const repo = fileURLToPath(new URL("..", import.meta.url));
const output = path.resolve(process.env.PD_ACCEPTANCE_OUTPUT || path.join(os.homedir(), "inventory", "acceptance"));
fs.mkdirSync(output, { recursive: true });
const run = fs.mkdtempSync(path.join(output, "run-"));
const app = path.join(run, "app");
const built = process.env.PD_ACCEPTANCE_BUILT === "1";
const report = path.join(output, "验收报告.md");
const results = [];
const images = [];
const processes = [];
const env = { PATH: process.env.PATH, HOME: run, NEXT_TELEMETRY_DISABLED: "1", PD_TRIAL_BUDGET: "0.01",
  PD_ACCEPTANCE_KB002_GLB: process.env.PD_ACCEPTANCE_KB002_GLB ? path.resolve(process.env.PD_ACCEPTANCE_KB002_GLB) : "",
  NODE_OPTIONS: `--import=${new URL("./acceptance-provider.mjs", import.meta.url).href}` };
let ws;

function launch(program, args, log, cwd = run) {
  const fd = fs.openSync(path.join(run, log), "w");
  const child = spawn(program, args, { cwd, env, detached: true, stdio: ["ignore", fd, fd] });
  fs.closeSync(fd);
  child.on("error", (error) => { console.error(error.message); });
  processes.push(child);
  return child;
}

function fixture(...args) {
  const r = spawnSync(process.execPath, ["--import", path.join(repo, "node_modules/tsx/dist/loader.mjs"),
    path.join(repo, "scripts/acceptance-fixture.mts"), ...args], { cwd: app, env, encoding: "utf8", timeout: 30000 });
  assert.equal(r.status, 0, r.stderr || String(r.error));
  return r.stdout.trim();
}

async function until(fn, label, timeout = 25000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const result = await fn();
    if (result) return result;
    await delay(180);
  }
  throw new Error(`等待超时：${label}`);
}

async function check(name, fn) {
  try { await fn(); results.push([name, "通过"]); }
  catch (error) { results.push([name, "失败"]); throw error; }
  console.log(`通过：${name}`);
}

try {
  await check("规则回归：产品构图与字标、道具与拍摄者、中文台词、过量空地、任务状态、旧页面和费用上限、成片与三维对照", () => {
    const suites = ["novice-stage", "novice-framing", "product-framing", "vision-qa", "short-speech", "run-poll", "stale-action", "trial-budget-poll", "shorts-hooks", "spend", "stage-consistency"];
    const r = spawnSync(process.execPath, ["--import", "tsx", "--test", ...suites.map((name) => `src/lib/${name}.test.ts`)], {
      cwd: repo, env: { ...env, NODE_OPTIONS: "" }, encoding: "utf8", timeout: 30000,
    });
    fs.writeFileSync(path.join(run, "rules.log"), r.stdout + r.stderr);
    assert.equal(r.status, 0, r.error?.message || `规则测试未通过：${path.join(run, "rules.log")}`);
  });
  fs.mkdirSync(app);
  fs.writeFileSync(path.join(app, "server-only.cjs"), "");
  fs.symlinkSync(path.join(repo, "node_modules"), path.join(app, "node_modules"));
  for (const entry of ["src", "public", "tsconfig.json", "package.json", "next.config.ts", "postcss.config.mjs"])
    fs.cpSync(path.join(repo, entry), path.join(app, entry), { recursive: true });
  if (built) {
    const build = path.join(repo, ".next");
    assert.ok(fs.existsSync(path.join(build, "BUILD_ID")), "请先运行 npm run build");
    fs.cpSync(build, path.join(app, ".next"), { recursive: true, filter: (file) => file !== path.join(build, "cache") });
  }
  const fixtureData = JSON.parse(fixture());
  const port = await new Promise((resolve, reject) => {
    const server = net.createServer().on("error", reject).listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
  const base = `http://127.0.0.1:${port}`;
  launch(process.execPath, [path.join(repo, "node_modules/next/dist/bin/next"), built ? "start" : "dev", "-H", "127.0.0.1", "-p", String(port)], "server.log", app);
  await until(async () => fetch(base + "/make", { signal: AbortSignal.timeout(2000) }).then((r) => r.ok).catch(() => false), "本地服务", 70000);
  const chrome = process.env.CHROME_BIN || ["google-chrome", "chromium", "chromium-browser", path.join(os.homedir(), ".local/bin/google-chrome")]
    .find((bin) => spawnSync(bin, ["--version"], { encoding: "utf8" }).status === 0);
  assert.ok(chrome, "找不到 Chrome/Chromium；请设置 CHROME_BIN");
  const profile = path.join(run, "chrome");
  launch(chrome, ["--headless=new", "--no-sandbox", "--disable-background-networking", "--no-first-run", "--disable-sync",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost", "--no-proxy-server", "--enable-unsafe-swiftshader",
    "--use-angle=swiftshader", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], "chrome.log");
  const debugPort = await until(() => fs.existsSync(path.join(profile, "DevToolsActivePort")) &&
    fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0], "Chrome");
  const tabs = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((r) => r.json());
  ws = new WebSocket(tabs.find((tab) => tab.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Chrome CDP connection timeout")), 10000);
    ws.onopen = () => { clearTimeout(timer); resolve(); };
    ws.onerror = () => { clearTimeout(timer); reject(new Error("Chrome CDP connection failed")); };
  });
  let id = 0;
  const pending = new Map();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    pending.get(m.id)?.(m);
  };
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++id;
    const timeout = setTimeout(() => { pending.delete(key); reject(new Error(`CDP timeout: ${method}`)); }, 20000);
    pending.set(key, (m) => { clearTimeout(timeout); pending.delete(key); if (m.error) reject(new Error(m.error.message)); else resolve(m.result); });
    ws.send(JSON.stringify({ id: key, method, params }));
  });
  const ev = async (expression) => {
    const res = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    return res.result.value;
  };
  const q = JSON.stringify;
  const has = (s) => until(() => ev(`document.body?.innerText.includes(${q(s)})`), s);
  const click = (s) => until(() => ev(`(()=>{const el=[...document.querySelectorAll("button,a")].find(x=>x.innerText?.trim()===${q(s)}&&!x.disabled&&x.getClientRects().length&&Object.keys(x).some(k=>k.startsWith("__reactProps"))); if (!el) return false; el.scrollIntoView({block:"nearest"});el.click(); return true})()`), s);
  const pick = (name, value) => until(() => ev(`(()=>{const input=[...document.querySelectorAll("input[name=" + ${q(name)} + "]")].find(x=>x.value===${q(value)}); if(!input || !Object.keys(input).some(k=>k.startsWith("__reactProps"))) return false; if(!input.checked) input.click(); return input.checked})()`), name);
  const select = (value, selector = "select", index = 0) => until(() => ev(`(()=>{const el=[...document.querySelectorAll(${q(selector)})].filter(x=>[...x.options].some(o=>o.value===${q(value)})&&Object.keys(x).some(k=>k.startsWith("__reactProps")))[${index}];if(!el)return false;el.value=${q(value)};el.dispatchEvent(new Event("change",{bubbles:true}));return true})()`), value);
  const next = () => click("下一步 →");
  const picture = async (name, size) => {
    const data = Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).data, "base64");
    const { width, height } = await sharp(data).metadata();
    assert.ok((size ? width === size[0] && height === size[1] : width >= 1000 && height >= 700) && data.length > 15000, `截图为空或尺寸不符：${name}`);
    fs.writeFileSync(path.join(run, name), data);
    images.push(name);
  };
  const photo = async (selector) => {
    const src = await until(() => ev(`(()=>{const img=document.querySelector(${q(selector)}); if (!img) return false; img.scrollIntoView({block:"nearest"}); return img.complete && img.naturalWidth && img.src})()`), selector);
    const response = await fetch(src, { signal: AbortSignal.timeout(10000) });
    assert.ok(response.ok);
    const bytes = Buffer.from(await response.arrayBuffer());
    const info = await sharp(bytes).metadata();
    assert.equal(info.format, "webp");
    assert.ok(Math.max(info.width, info.height) <= 480 && bytes.length <= 120 * 1024);
    assert.ok(await ev(`(()=>{const img=document.querySelector(${q(selector)}), a=img.getBoundingClientRect(), b=img.closest('.nv-photo-frame').getBoundingClientRect();return getComputedStyle(img).objectFit==="cover"&&a.width>=100&&a.height>=80&&a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1})()`), "照片未填满卡片或溢出");
    return src;
  };
  await cdp("Page.enable");
  const viewport = (width, height) => cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await viewport(1440, 900);
  await cdp("Page.navigate", { url: base + "/make?product=" + fixtureData.project });
  await check("已有短片桌面并排、窄屏上下排列；过滤素材和空草稿，可筛选、归档和还原", async () => {
    await has("已有短片");
    fixture("library", fixtureData.project);
    const cards = () => ev(`[...document.querySelectorAll(".nv-short-card h3")].map(el=>el.innerText).join("|")`);
    const show = (titles) => until(async () => await cards() === titles, "短片列表：" + titles);
    const filter = async (name) => {
      await until(() => ev(`(()=>{const el=[...document.querySelectorAll('.nv-library-filters a')].find(el=>el.innerText.startsWith(${q(name)})); if (!el || !Object.keys(el).some(k=>k.startsWith('__reactProps'))) return false; el.click(); return true})()`), name);
      await until(() => ev(`document.querySelector('.nv-library-filters [aria-current]')?.innerText.startsWith(${q(name)})`), name + "筛选已选");
    };
    await show("周末骑车|客厅试骑");
    await photo(".nv-tile .nv-photo-img");
    assert.ok(await ev(`(()=>{const grid=document.querySelector(".nv-tiles"), tile=grid.firstElementChild;
      return grid.children.length === 1 && tile.offsetWidth <= 240 && tile.offsetWidth < grid.clientWidth / 2})()`), "单个产品不应撑满选产品栏");
    await ev("window.scrollTo(0, 0)");
    const layout = (desktop) => ev(`(()=>{const a=document.querySelector(".nv-picker").getBoundingClientRect(), b=document.querySelector(".nv-library").getBoundingClientRect();
      return ${desktop ? "b.left > a.right && Math.abs(a.top - b.top) < 2 && b.bottom <= innerHeight" : "b.top > a.bottom && Math.abs(a.left - b.left) < 2"} && document.documentElement.scrollWidth <= innerWidth})()`);
    await until(() => layout(true), "桌面同一屏左右两栏");
    await until(() => ev(`[...document.querySelectorAll(".nv-short-card img")].every(i=>i.complete&&i.naturalWidth)`), "短片缩略图");
    await picture("10-已有短片.png");
    await viewport(390, 844);
    await until(() => layout(false), "窄屏上下两栏且无横向溢出");
    await viewport(1440, 1000);
    await filter("已完成");
    await show("客厅试骑");
    await filter("进行中");
    await show("周末骑车");
    await click("归档");
    await show("");
    await filter("已归档");
    await show("周末骑车");
    await cdp("Page.reload", { ignoreCache: true });
    await has("还原");
    await show("周末骑车");
    await click("还原");
    await show("");
    await filter("全部");
    await show("周末骑车|客厅试骑");
    fixture("library", fixtureData.project);
  });
  await check("选产品与颜色照片；缩略图尺寸、格式、不溢出", async () => {
    await has("先选一个产品");
    await photo(".nv-photo-img");
    await picture("01-产品.png");
    await click("＋ 新建短片");
    await select("pov-gift");
    await pick("color", fixtureData.color);
    await photo("fieldset .nv-photo-img");
    await next();
  });
  await check("家庭照片与缺图占位；可以选择家庭", async () => {
    await has("选择出镜家庭");
    await photo(".nv-photo-families .nv-photo-img");
    await has("暂无照片");
    await pick("family", fixtureData.family);
    await picture("02-家庭.png");
    await next();
  });
  await check("同类场地去重；无节日与生日使用不同参考照", async () => {
    await has("拍摄场地");
    const selector = ".nv-photo-scenes .nv-photo-img";
    assert.match(await photo(selector), new RegExp(fixtureData.baseId));
    assert.equal(await ev(`[...document.querySelectorAll(".nv-photo-scenes .nv-photo-name")].filter(x=>/^客厅/.test(x.innerText)).length`), 1);
    await pick("scene", fixtureData.scene);
    await select("birthday");
    await until(() => ev(`document.querySelector(${q(selector)})?.src.includes(${q(fixtureData.holidayId)})`), "生日参考照");
    await picture("03-生日场地.png");
    await select("none");
    await until(() => ev(`document.querySelector(${q(selector)})?.src.includes(${q(fixtureData.baseId)})`), "日常参考照");
    await picture("04-日常场地.png");
    await next();
  });
  await check("一键生成整条故事；镜头和运镜可下拉编辑；分镜和步骤不出现旧术语", async () => {
    await click("一键生成故事");
    await until(() => ev(`[...document.querySelectorAll("textarea[required]")].length===3 && [...document.querySelectorAll("textarea[required]")].every(x=>x.value.length>5&&!x.disabled)`), "三镜生成且可编辑");
    assert.doesNotMatch(await ev("document.querySelector('main').innerText"), /\b(?:POV|CTA)\b|灰模|起幅/);
    assert.deepEqual(await ev(`[...document.querySelectorAll("fieldset")].filter(x=>x.querySelector("textarea[required]")).map(x=>[...x.querySelectorAll("select")].map(s=>s.value))`),
      [["中景", "push", "自动"], ["中景", "static", "斜正面"], ["中景", "orbitR", "自动"]]);
    await select("全景", "fieldset select", 2);
    await select("orbitL", "fieldset select", 2);
    await picture("05-一键故事.png");
    await next();
    await click("创建短片，查看自动摆位 →");
  });
  const nav = 'nav[aria-label="选择镜头"]';
  const chooseShot = async (i) => {
    const selector = q(`${nav} button:nth-child(${i + 1})`);
    await until(() => ev(`(()=>{const el=document.querySelector(${selector});if(!el||el.disabled||!Object.keys(el).some(k=>k.startsWith("__reactProps")))return false;if(el.getAttribute("aria-current")!=="true")el.click();return true})()`), `选择第 ${i + 1} 镜`);
    await until(() => ev(`document.querySelector(${selector})?.getAttribute("aria-current")==="true" && document.querySelector("canvas[data-world]")?.width>100`), `第 ${i + 1} 镜`, 45000);
  };
  const shotSaved = () => until(() => ev(`document.querySelector(${q(nav)}+" [aria-current=true]")?.innerText.includes("已保存")`), "当前镜头已保存");
  const modelReady = () => env.PD_ACCEPTANCE_KB002_GLB
    ? until(() => ev('!!document.querySelector("canvas[data-model-ready=true]")'), "已加载真实 KB002 模型")
    : Promise.resolve();
  let video;
  await check("三镜自动摆位、完整且足够大的产品、扶车/骑行、拍摄者不出镜、英文台词", async () => {
    await has("已自动摆好");
    await until(() => ev(`document.querySelectorAll(${q(nav + " button")}).length===3 && document.querySelector("canvas[data-world]")?.width>100`), "三镜及可见三维场景");
    video = new URL(await ev("location.href")).searchParams.get("video");
    assert.ok(video);
    fixture("verify", video, fixtureData.family);
    await picture("06-自动摆位.png");
    for (const i of [0, 1, 2]) {
      await chooseShot(i);
      await modelReady();
      await ev('document.querySelector("canvas[data-world]").scrollIntoView({block:"center"})');
      await picture(`14-第${i + 1}镜-摆位.png`);
    }
    await chooseShot(0);
  });
  await check("旧第 2 镜双手没有碰到车把：自动摆位重做，手调修正保留机位", async () => {
    await chooseShot(1);
    const url = await ev("location.href");
    const reload = () => cdp("Page.navigate", { url: url + "&legacy=" + Date.now() });
    fixture("legacy-auto", video);
    await reload();
    await has("旧摆位里人物的手没有碰到车，已重新摆好");
    await has("遇到难题");
    await has("扶住车把");
    await modelReady();
    await ev('document.querySelector("canvas[data-world]").scrollIntoView({block:"center"})');
    await picture("16-旧第2镜自动修正.png");
    await click("保存这一镜");
    await shotSaved();
    fixture("legacy-fixed", video);
    const camera = fixture("legacy-manual", video);
    await reload();
    await has("这一镜人没扶到车，点此修正");
    await modelReady();
    await ev('document.querySelector("canvas[data-world]").scrollIntoView({block:"center"})');
    await picture("17-旧第2镜手动修正前.png");
    await click("这一镜人没扶到车，点此修正");
    await has("扶住车把");
    await modelReady();
    await ev('document.querySelector("canvas[data-world]").scrollIntoView({block:"center"})');
    await picture("18-旧第2镜手动修正后.png");
    await click("保存这一镜");
    await shotSaved();
    const cameraCoordinates = (value) => JSON.parse(value, (_, x) => typeof x === "number" ? Number(x.toFixed(8)) : x);
    assert.deepEqual(cameraCoordinates(fixture("legacy-fixed", video)), cameraCoordinates(camera));
    await chooseShot(0);
  });
  await check("选择产品动作和运镜立即预览；结束后只播放一次", async () => {
    const canvasChange = async (value, selector, desc) => {
      await until(() => ev(`document.querySelector("canvas[data-camera]")?.width>100 && document.querySelector(${q(selector)})?.options.length>0`), "预览和下拉选项");
      const render = async () => {
        const bounds = await ev(`[...document.querySelectorAll("canvas[data-world],canvas[data-camera]")].map(c=>{const r=c.getBoundingClientRect();return {left:Math.ceil(r.left)+3,top:Math.ceil(r.top)+3,width:Math.floor(r.width)-8,height:Math.floor(r.height)-8}})`);
        const { data } = await cdp("Page.captureScreenshot", { format: "png" });
        return Promise.all(bounds.map((rect) => sharp(Buffer.from(data, "base64")).extract(rect).raw().toBuffer()));
      };
      const before = await render();
      await select(value, selector);
      await has("暂停");
      await until(async () => {
        const next = await render();
        return next.length === 2 && next.every((pixels, index) => !pixels.equals(before[index]));
      }, "3D 和相机画面自动更新");
      await has(desc);
      await has("播放预览");
    };
    await canvasChange("slide", "[data-novice-action]", "沿场地横向移动 15 厘米");
    await canvasChange("rise", "[data-novice-move]", "相机垂直升高");
    await picture("09-动作和运镜说明.png");
    await click("一键摆好");
  });
  await check("场内相机手柄可拖动，保存及刷新后保留构图", async () => {
    const bounds = await ev(`(()=>{const canvas=document.querySelector("canvas[data-world]");canvas.scrollIntoView({block:"center"});const r=canvas.getBoundingClientRect();return {x:Math.ceil(r.x),y:Math.ceil(r.y),width:Math.floor(r.width)-2,height:Math.floor(r.height)-2}})()`);
    const { data } = await cdp("Page.captureScreenshot", { format: "png" });
    const pixels = await sharp(Buffer.from(data, "base64")).extract({ left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height }).removeAlpha().raw().toBuffer();
    const points = [];
    for (let i = 0; i < pixels.length; i += 3)
      if (pixels[i] === 217 && pixels[i + 1] === 119 && pixels[i + 2] === 6) points.push(i / 3);
    assert.ok(points.length > 10, "3D 场景没有渲染出相机标记");
    const center = points.reduce(([x, y], i) => [x + i % bounds.width, y + Math.floor(i / bounds.width)], [0, 0]);
    const x = bounds.x + center[0] / points.length;
    const y = bounds.y + center[1] / points.length;
    await cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
    await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
    const before = await ev(`document.querySelector("canvas[data-camera]").toDataURL()`);
    await ev(`[...document.querySelectorAll("details")].find(d=>d.querySelector("summary")?.innerText==="查看最终生成提示词").open=true`);
    const promptSelector = '[aria-label="第一张画面提示词"]';
    const beforePrompt = await until(() => ev(`document.querySelector(${q(promptSelector)})?.value`), "打开首帧提示词");
    const handle = await until(() => ev(`(()=>{const el=document.querySelector("[data-handle=zoom]"); if(!el || !el.getClientRects().length)return false;el.scrollIntoView({block:"center"});const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`), "相机变焦手柄");
    await cdp("Input.dispatchMouseEvent", { type: "mousePressed", ...handle, button: "left", buttons: 1, clickCount: 1 });
    await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: handle.x + 4, y: handle.y, button: "left", buttons: 1 });
    await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x: handle.x + 4, y: handle.y, button: "left", clickCount: 1 });
    await until(() => ev(`document.querySelector("canvas[data-camera]").toDataURL()!==${q(before)}`), "实时相机预览变化");
    await until(() => ev(`!!document.querySelector(${q(promptSelector)})?.value && document.querySelector(${q(promptSelector)}).value!==${q(beforePrompt)}`), "提示词随相机手柄更新");
    await picture("07-相机手柄.png");
    await click("保存这一镜");
    await shotSaved();
    await cdp("Page.reload");
    await shotSaved();
    fixture("saved", video);
  });
  await check("自定义故事按镜编辑；增减人物和改变动作同步到摘要及两份最终提示词开头", async () => {
    await until(() => ev(`(()=>{if(new URLSearchParams(location.search).get("step")==="2")return true;const a=document.querySelector('nav[aria-label="制作步骤"] a[href*="step=2"]');if(!a)return false;a.click();return true})()`), "前往第 2 步");
    await until(() => ev(`new URLSearchParams(location.search).get("step")==="2" && document.querySelector("canvas[data-world]")?.width>100`), "回到第 2 步");
    await chooseShot(2);
    const people = '[aria-label="出镜人物"] input';
    const editor = 'details textarea[maxlength="1200"]';
    const framePrompt = '[aria-label="第一张画面提示词"]';
    const videoPrompt = '[aria-label="视频提示词"]';
    const castSummary = "[data-cast-summary]";
    const castFacts = (present, absent = [], action = "") => until(() => ev(`(()=>{
      const summary=document.querySelector(${q(castSummary)})?.textContent ?? "";
      if(!summary.startsWith("已同步人物：")) return false;
      const present=${q(present)}, absent=${q(absent)}, action=${q(action)};
      return present.every(name=>summary.includes(name)) && absent.every(name=>!summary.includes(name)) &&
        [${q(framePrompt)},${q(videoPrompt)}].every(selector=>{
          const prompt=document.querySelector(selector)?.value ?? "";
          const head=prompt.split("Occasion rule")[0].split("\\n").filter(line=>/^Person \\d+:/.test(line)).join("\\n");
          return present.every(name=>head.includes(name+" (")) && absent.every(name=>!head.includes(name+" (")) &&
            (present.length ? !!head && (!action || head.includes(action)) : prompt.split("\\n")[1]?.startsWith("No people are in the frame"));
        });
    })()`), `摘要和首帧、视频提示词开头均已同步：${present.join("、") || "无出镜人物"}`);
    const setText = (selector, value) => ev(`(()=>{const el=document.querySelector(${q(selector)});Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(el,${q(value)});el.dispatchEvent(new Event("input",{bubbles:true}));})()`);
    const active = await ev(`[...document.querySelectorAll(${q(people)})].findIndex(e=>e.checked)`);
    assert.ok(active >= 0);
    await setText(editor, "蓝色扶手上有一道晨光。");
    await ev(`document.querySelectorAll(${q(people)})[${active}].click()`);
    await has("没有出镜人物，只拍产品");
    await ev(`[...document.querySelectorAll("details")].find(d=>d.querySelector("summary")?.innerText==="查看最终生成提示词").open=true`);
    await until(() => ev(`document.querySelector('[aria-label="第一张画面提示词"]')?.value.includes("No people are in the frame")`), "零人画面提示词");
    const name = await ev(`document.querySelectorAll(${q(people)})[${active}].parentElement.innerText.trim()`);
    await castFacts([], [name]);
    await has("已同步人物：无（只拍产品）");
    const manualPrompt = "Keep the chosen composition, with soft morning light.";
    await setText(framePrompt, manualPrompt);
    await has("手动修改，不随摆位变化");
    await setText(editor, `${name} 双手扶住车把，抬头看前方。`);
    await ev(`document.querySelectorAll(${q(people)})[${active}].click()`);
    await has("扶住车把");
    assert.equal(await ev(`document.querySelector(${q(framePrompt)})?.value`), manualPrompt);
    await click("恢复自动提示词");
    await until(() => ev(`document.querySelector('[aria-label="第一张画面提示词"]')?.value.includes("抬头看前方")`), "故事和重新加入的人进入提示词");
    await castFacts([name], [], "both hands on the end grips");
    const added = await ev(`[...document.querySelectorAll(${q(people)})].findIndex((el,i)=>i!==${active}&&!el.checked)`);
    assert.ok(added >= 0);
    const addedName = await ev(`document.querySelectorAll(${q(people)})[${added}].parentElement.innerText.trim()`);
    await ev(`document.querySelectorAll(${q(people)})[${added}].click()`);
    await castFacts([name, addedName]);
    await select("蹲在产品旁看产品", `select[aria-label="${addedName}的动作"]`);
    await castFacts([name, addedName], [], "crouching");
    await has(`${addedName}（蹲`);
    assert.ok(await ev(`document.querySelector(${q(framePrompt)}).value.length <= 5000`), "两人入镜的首帧提示词不能超过 Sunburst 上限");
    await ev(`document.querySelector(${q(castSummary)}).scrollIntoView({block:"center"})`);
    await picture("19-两人同步到首帧与视频提示词.png");
    await ev(`document.querySelectorAll(${q(people)})[${added}].click()`);
    await castFacts([name], [addedName]);
    await modelReady();
    await ev('document.querySelector("canvas[data-world]").scrollIntoView({block:"center"})');
    await picture("15-自定义故事与摆位.png");
    await click("保存这一镜");
    await shotSaved();
    await chooseShot(0);
  });
  if (env.PD_ACCEPTANCE_KB002_GLB) await check("真实 KB002：四种扶车姿势与尺寸矩阵，动作选择同步到两个提示词", async () => {
    fixture("hold-variants", video);
    const firstShotUrl = await ev("location.href");
    await chooseShot(2);
    const member = await until(() => ev(`document.querySelector('[aria-label="出镜人物"] input:checked')?.parentElement.innerText.trim()`), "扶车人物");
    await ev(`[...document.querySelectorAll("details")].find(d=>d.querySelector("summary")?.innerText==="查看最终生成提示词").open=true`);
    for (const [variant, label, prompt] of [
      ["push", "同向双手扶车把", "facing the bike's direction"],
      ["front", "车头前双手扶车把", "stands at the front wheel facing the bike"],
      ["grip-seat", "一手扶车把、一手扶车座", "one hand on the near handlebar grip and the other on the saddle"],
      ["one-hand", "单手扶车把", "one hand on the near handlebar grip and the free arm relaxed"],
    ]) {
      await select(label, `select[aria-label="${member}的动作"]`);
      await until(() => ev(`!!document.querySelector(${q(`[data-hold-variant="${variant}"]`)})`), label + "已摆好");
      await modelReady();
      await ev('document.querySelector("canvas[data-world]").scrollIntoView({block:"center"})');
      await picture(`20-扶车-${variant}.png`);
      await until(() => ev(`["第一张画面提示词", "视频提示词"].every(label =>
        (document.querySelector('textarea[aria-label="'+label+'"]')?.value ?? "").split("Occasion rule")[0].split("\\n").some(line =>
          /^Person \\d+:/.test(line) && line.includes(${q(prompt)})))`), label + "已同步到提示词");
    }
    await click("保存这一镜");
    await has("下一步，看成片");
    await shotSaved();
    await cdp("Page.navigate", { url: firstShotUrl });
    await until(() => ev(`location.href===${q(firstShotUrl)} && document.querySelector(${q(nav + " button:first-child")})?.getAttribute("aria-current")==="true"`), "回到已保存的第 1 镜");
  });
  await check("先显示完整报价；超试用额度不能确认；取消后零任务零消费", async () => {
    await modelReady();
    await click("一键摆好");
    await click("保存这一镜");
    await has("这一镜的摆位已保存");
    await until(() => ev(`document.querySelector('nav[aria-label="制作步骤"] a[href*="step=3"]')?.click() || location.search.includes("step=3")`), "成片步骤");
    await click("确认三维构图");
    await click("查看第一张画面的价格");
    await has("本次合计");
    await has("试用版总预算");
    assert.ok(await ev(`[...document.querySelectorAll("button")].some(x=>x.innerText.trim()==="确认支付并生成"&&x.disabled)`));
    await picture("08-预算与报价.png");
    await click("取消");
    assert.ok(await ev(`!document.querySelector('[aria-label="生成报价"]')`));
    fixture("saved", video);
    const serverLog = fs.readFileSync(path.join(run, "server.log"), "utf8");
    assert.match(serverLog, /\[acceptance\] mock estimate/);
    assert.doesNotMatch(serverLog, /outbound request blocked/);
  });
  await check("接受大于 10 MB 的上传、拒绝大于 20 MB 的上传；数据库与图片存储可读", async () => {
    const bytes = await sharp({ create: { width: 50, height: 50, channels: 3, background: "green" } }).png().toBuffer();
    for (const [mb, expected] of [[11, 200], [21, 400]]) {
      const form = new FormData();
      form.set("kind", "product_photo");
      form.set("file", new Blob([bytes, Buffer.alloc(mb * 1024 * 1024 - bytes.length)], { type: "image/png" }), "acceptance.png");
      const response = await fetch(base + "/api/projects/" + fixtureData.project + "/assets", { method: "POST", body: form, signal: AbortSignal.timeout(20000) });
      const data = await response.json();
      assert.equal(response.status, expected, JSON.stringify(data));
      assert.equal(data.added, expected === 200 ? 1 : 0);
      if (expected === 400) assert.match(data.errors[0], /20 MB/);
    }
  });
  await check("用户可以确认删除自己的短片；保留账本和成片文件", async () => {
    fixture("seed-delete", fixtureData.finished);
    await cdp("Page.navigate", { url: base + "/make?product=" + fixtureData.project + "&shorts=done" });
    await click("删除");
    await has("删除「客厅试骑」？");
    await has("不能在这里撤销");
    await click("取消");
    await has("客厅试骑");
    await click("删除");
    await click("确认删除");
    await has("短片已删除。");
    await until(() => ev("!document.querySelector('.nv-short-card')"), "已删除短片从列表消失");
    await cdp("Page.reload");
    await has("这里还没有短片。");
    fixture("verify-delete", fixtureData.finished);
  });
  await check("桌面端两栏独立滚动；新建短片按钮固定在栏头；窄屏整页滚动", async () => {
    fixture("long-library", fixtureData.project);
    await viewport(1440, 900);
    await cdp("Page.navigate", { url: base + "/make?product=" + fixtureData.project });
    await has("骑行练习 · 12");
    const sides = [".nv-picker", ".nv-library-body"];
    const scrolls = () => ev(`[... ${q(sides)}.map(s=>document.querySelector(s).scrollTop), window.scrollY]`);
    const reviewLayout = () => ev(`(()=>{
      const title=document.querySelector("#nv-short-library"), action=document.querySelector(".nv-new-short"), library=document.querySelector(".nv-library");
      if(!action || !action.closest(".nv-library-header") || action.closest(".nv-library-body") || document.querySelectorAll('a[href*="new=1"]').length !== 1) return false;
      const a=action.getBoundingClientRect(), t=title.getBoundingClientRect(), l=library.getBoundingClientRect(), style=getComputedStyle(action);
      return a.left > t.right && a.top < t.bottom && a.bottom > t.top && l.right - a.right <= 22 &&
        style.backgroundColor === "rgb(21, 88, 219)" && style.color === "rgb(255, 255, 255)" && parseFloat(style.borderRadius) >= 6 &&
        parseFloat(style.paddingLeft) >= 10 && a.height >= 36 &&
        document.documentElement.scrollWidth <= innerWidth &&
        [...library.querySelectorAll(".nv-short-actions > *")].every(control=>{
          const c=control.getBoundingClientRect(), card=control.closest(".nv-short-card").getBoundingClientRect(), css=getComputedStyle(control);
          return c.left >= card.left && c.right <= card.right && parseFloat(css.borderRadius) >= 6;
        });
    })()`);
    const wheel = async (selector) => {
      const { x, y } = await ev(`(()=>{const r=document.querySelector(${q(selector)}).getBoundingClientRect(); return {x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2)}})()`);
      await cdp("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: 400 });
    };
    const panes = await ev(`${q(sides)}.map(s=>{const el=document.querySelector(s); return {selector:s,
      height:el.clientHeight, content:el.scrollHeight, bottom:el.getBoundingClientRect().bottom, viewport:innerHeight}})`);
    assert.ok(panes.every(p => p.content > p.height && p.bottom <= p.viewport), JSON.stringify(panes));
    assert.ok(await reviewLayout(), "新建按钮在短片栏头右侧，且按钮和卡片样式正确");
    const buttonTop = () => ev('document.querySelector(".nv-new-short").getBoundingClientRect().top');
    const fixedTop = await buttonTop();
    assert.deepEqual(await scrolls(), [0, 0, 0]);
    await wheel(sides[0]);
    const left = await until(async () => (await scrolls())[0], "左栏可以单独滚动");
    assert.deepEqual(await scrolls(), [left, 0, 0]);
    await wheel(sides[1]);
    const right = await until(async () => (await scrolls())[1], "右栏可以单独滚动");
    assert.deepEqual(await scrolls(), [left, right, 0]);
    assert.equal(await buttonTop(), fixedTop, "滚动短片时新建按钮不动");
    await ev(`${q(sides)}.forEach(s=>document.querySelector(s).scrollTop=0)`);
    await until(() => ev(`[...document.querySelectorAll(".nv-tile[data-selected=true] img, .nv-short-card:nth-child(-n+3) img")]
      .filter(img=>img.getBoundingClientRect().top < innerHeight).every(img=>img.complete && img.naturalWidth && getComputedStyle(img).visibility === "visible")`), "长列表可见缩略图");
    await picture("11-已有短片独立滚动.png");
    await viewport(1648, 1580);
    await until(reviewLayout, "宽屏短片栏头与卡片排版");
    await picture("12-新建短片-宽屏.png", [1648, 1580]);
    await viewport(390, 844);
    await until(() => ev(`${q(sides)}.every(s=>{const el=document.querySelector(s);return getComputedStyle(el).overflowY==="visible" && el.scrollHeight===el.clientHeight})`), "窄屏无内部滚动条");
    await ev("window.scrollTo(0, document.querySelector('.nv-library').offsetTop)");
    assert.deepEqual((await scrolls()).slice(0, 2), [0, 0]);
    assert.ok((await scrolls())[2] > 0);
    await until(reviewLayout, "窄屏短片栏头与卡片排版");
    await picture("13-新建短片-窄屏.png", [390, 844]);
  });
} catch (error) {
  console.error(error);
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ id: -1, method: "Runtime.evaluate", params: { expression: "document.body?.innerText.slice(0,3500)", returnByValue: true } }));
    ws.addEventListener("message", ({data}) => { const m = JSON.parse(data); if (m.id === -1) console.error(m.result?.result?.value); }, { once: true });
    await delay(200);
  }
  results.push(["本轮验收", "失败（详见终端及本地日志）"]);
  process.exitCode = 1;
} finally {
  ws?.close();
  for (const child of processes.reverse()) if (child.pid) {
    try { process.kill(-child.pid, "SIGTERM"); } catch (error) { if (error.code !== "ESRCH") throw error; }
  }
  fs.writeFileSync(report, ["# 新手交付验收", "", "测试使用合成素材、独立 SQLite 和模拟估价；不调用真实生成服务。", "",
    "| 检查 | 结果 |", "|---|---|", ...results.map(([name, status]) => `| ${name} | ${status} |`), "",
    "## 截图", ...images.map((name) => `- [${name}](./${path.basename(run)}/${name})`), "",
    `本地日志：[${path.basename(run)}/server.log](./${path.basename(run)}/server.log)`, "",
    "真实成片的字标、自然表演、语音和视觉识别不能由无付费浏览器流程验证；任务失败的实际扣费须与供应商账单核对。", ""].join("\n"));
  console.log(report);
}
