"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PhotoChoices } from "@/components/novice/PhotoChoices";
import { createNoviceDraft, generateNoviceStory } from "@/app/make/actions";
import { confirmBibleAction } from "@/app/actions";
import { noviceHref } from "@/lib/novice-flow";
import { noviceError } from "@/lib/novice-error";
import { askConfirm } from "@/components/ConfirmHost";
import { MAX_NOVICE_SHOTS, NOVICE_ANGLES, NOVICE_SHOT_SIZES, noviceCameraOf, noviceCameraText, type NoviceShot } from "@/lib/novice-draft";
import { MOVES } from "@/lib/shorts-set";
import { useUpdateDraft } from "@/lib/use-update-draft";
import { THEMES } from "@/lib/shorts-scenes";
import { VIDEO_MAX_SEC, VIDEO_USD_PER_SEC, type VideoResolution } from "@/lib/shorts";
import type { ProductGap } from "@/lib/product-readiness";
import type { PhotoChoice } from "@/lib/novice-photos";

type Choice = { id: string; label: string };
type Style = Choice & { shots?: NoviceShot[]; theme?: string; themeText?: string; resolution?: VideoResolution };
const opening: NoviceShot = { beat: "开头", description: "展示产品全貌，让观众看清产品。", caption: "", useSeconds: 4 };
const steps = ["这条短片怎么拍？", "谁出镜？", "在哪里拍？", "每一镜拍什么？", "确认短片设定"];

export function NoviceCreate({ product, styles, families, scenes, colors, readiness }: {
  product: { id: string; name: string }; styles: Style[]; families: PhotoChoice[]; scenes: PhotoChoice[]; colors: PhotoChoice[]; readiness: ProductGap[];
}) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<Parameters<typeof createNoviceDraft>[1]>({
    title: `${product.name} · 新短片`, style: "cinematic", family: "", scene: "", theme: "none", themeText: "",
    color: "", sound: false, resolution: "720p", brief: "", shots: [opening],
  });
  const [busy, setBusy] = useState(false);
  const [storyBusy, setStoryBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const fields = readiness.flatMap((gap) => gap.fields ?? []);
  const [facts, setFacts] = useState(() => Object.fromEntries(fields.map((field) => [field.key, field.value])));
  const [savedFacts, setSavedFacts] = useState(false);
  useUpdateDraft(`novice-new:${product.id}`, done ? null : { step, form, facts }, (draft) => { setStep(draft.step); setForm(draft.form); setFacts(draft.facts); }, true);
  const update = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const selected = styles.find((s) => s.id === form.style);
  const copy = form.style.startsWith("tpl:");
  const shotUpdate = (i: number, patch: Partial<NoviceShot>) => update({ shots: form.shots.map((shot, j) => j === i ? { ...shot, ...patch } : shot) });
  const options = (choices: Choice[]) => choices.map((choice) => <option value={choice.id} key={choice.id}>{choice.label}</option>);
  const label = (choices: PhotoChoice[], id: string, fallback: string) => choices.find((c) => c.id === id || c.aliases?.includes(id))?.label ?? fallback;
  const generateStory = async () => {
    const hasStory = form.shots.length !== 1 || JSON.stringify(form.shots[0]) !== JSON.stringify(opening);
    if (hasStory && !await askConfirm("生成的新故事会替换目前的分镜。要继续吗？", "替换分镜")) return;
    setStoryBusy(true);
    setError("");
    try {
      const { shots, error } = await generateNoviceStory(product.id, { ...form, alternate: noviceCameraOf(form.shots[0]?.camera).move === "push" });
      if (!shots) throw new Error(error);
      update({ shots });
    } catch (e) { setError(noviceError(e, "没能生成故事，请再试一次。")); }
    finally { setStoryBusy(false); }
  };
  const saveFacts = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await confirmBibleAction(product.id, Object.fromEntries(fields.map((f) => [f.key, facts[f.key] ?? ""])));
      if (response.error) throw new Error(response.error);
      setSavedFacts(true);
      router.refresh();
    } catch (e) { setError(noviceError(e, "请检查产品资料，再保存。")); }
    finally { setBusy(false); }
  };
  const submit = async () => {
    setError("");
    if (step === 2 && form.theme === "custom" && !form.themeText.trim()) return setError("请写明自定义场合。");
    if (step < steps.length - 1) return setStep(step + 1);
    setBusy(true);
    try {
      const r = await createNoviceDraft(product.id, form);
      if (!r.id) throw new Error(r.error);
      if (r.error) { setError(noviceError(r.error)); setDone(true); return; }
      setDone(true);
      router.push(noviceHref(product.id, r.id, 2));
    } catch (e) { setError(noviceError(e, "请检查刚填的内容，再试一次。")); }
    finally { setBusy(false); }
  };
  return <section className="nv-card mx-auto max-w-2xl space-y-4">
    <p className="nv-sub">新建短片 · {product.name} · {step + 1} / {steps.length}</p>
    <h1>{steps[step]}</h1>
    <form className="space-y-4 [&_label]:block [&_input:not([type=checkbox])]:block [&_input:not([type=checkbox])]:w-full [&_select]:block [&_select]:w-full [&_textarea]:block [&_textarea]:w-full"
      onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      {step === 0 ? <>
        <label>短片名称 <input required value={form.title} maxLength={60} onChange={(e) => update({ title: e.target.value })} /></label>
        <label>拍法或模板 <select value={form.style} onChange={(e) => {
          const style = styles.find((s) => s.id === e.target.value);
          update({ style: e.target.value, ...(e.target.value.startsWith("tpl:") ? { scene: "" } : {}),
            ...(style?.theme ? { theme: style.theme, themeText: style.themeText ?? "" } : {}), ...(style?.resolution ? { resolution: style.resolution } : {}) });
        }}><option value="cinematic">自由拍摄（自己安排镜头）</option>{options(styles.filter((s) => s.id !== "cinematic"))}</select></label>
        {colors.length ? <PhotoChoices name="color" title="拍哪个颜色" choices={colors} value={form.color} onChange={(color) => update({ color })} /> : null}
        <p className="nv-sub">新建和手写镜头不收费。AI 创意和开头模板库仍可在专家模式使用。</p>
        {readiness.length ? <details className="nv-sub space-y-2"><summary>查看产品资料建议</summary><ul className="list-disc pl-5">{readiness.map((item) => <li key={item.text}>{item.text}</li>)}</ul>
          {fields.map((field) => <label key={field.key}>{field.label} <input maxLength={200} value={facts[field.key] ?? ""}
            onChange={(e) => { setSavedFacts(false); setFacts((values) => ({ ...values, [field.key]: e.target.value })); }} /></label>)}
          {fields.length ? <button className="nv-button" type="button" disabled={busy || savedFacts} onClick={() => void saveFacts()}>确认并保存产品资料</button> : null}
          <Link className="underline" href={`/projects/${product.id}/product`}>去产品页补充照片或包装资料</Link>
        </details> : null}
        {savedFacts ? <p role="status" className="nv-sub">产品资料已保存。</p> : null}
      </> : null}
      {step === 1 ? <>
        <PhotoChoices name="family" title="选择出镜家庭" choices={[{ id: "", label: "不选家庭" }, ...families]} value={form.family} onChange={(family) => update({ family })} family />
        <p className="nv-sub">可以不选家庭；想让谁出镜，也可以在「每一镜拍什么？」里写进镜头说明。拍摄者不出镜。</p>
      </> : null}
      {step === 2 ? <>
        <label>节日或场合 <select value={form.theme} onChange={(e) => update({ theme: e.target.value })}>{options(THEMES)}</select></label>
        {form.theme === "custom" ? <label>写明自定义场合 <input required maxLength={300} value={form.themeText} onChange={(e) => update({ themeText: e.target.value })} /></label> : null}
        {copy ? <p>拍摄场地：沿用模板场地</p> : <>
          <PhotoChoices name="scene" title="拍摄场地"
            choices={[{ id: "", label: "不指定场地" }, ...scenes.map((scene) => {
              const photo = scene.occasionPhotos?.[form.theme];
              return photo ? { ...scene, photos: [photo] } : scene;
            })]} value={form.scene} onChange={(scene) => update({ scene })} />
          <p className="nv-sub">默认显示日常场地。选了节日或场合才显示对应装饰照片（如果已有）。</p>
        </>}
      </> : null}
      {step === 3 ? <>
        <label>整条短片想强调什么（可选） <textarea rows={2} maxLength={1000} value={form.brief} onChange={(e) => update({ brief: e.target.value })} /></label>
        {copy ? <><p>直接复制「{selected?.label}」的镜头。创建后可在专家模式修改模板的剧本和开头。</p><ol className="list-decimal pl-6">
          {selected?.shots?.map((s, i) => <li key={i}>{s.beat} · {s.useSeconds} 秒</li>)}</ol></> : <>
          <p className="nv-sub">第一镜就是开头。写画面可以用中文；说出口的话只用英文或其他非中文语言。</p>
          <button className="nv-primary" type="button" disabled={storyBusy} onClick={() => void generateStory()}>{storyBusy ? "正在生成故事…" : "一键生成故事"}</button>
          <p className="nv-sub">免费生成整条故事草稿。下面每一镜都可以调整，也可以重新生成。</p>
          {form.shots.map((shot, i) => {
            const camera = noviceCameraOf(shot.camera);
            const updateCamera = (patch: Partial<typeof camera>) => shotUpdate(i, { camera: noviceCameraText({ ...camera, ...patch }) });
            return <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3" key={i}>
            <legend>第 {i + 1} 镜{i === 0 ? " · 开头" : ""}</legend>
            <label>镜头名称 <input value={shot.beat} maxLength={60} onChange={(e) => shotUpdate(i, { beat: e.target.value })} /></label>
            <label>要拍的画面 <textarea required rows={2} maxLength={1200} value={shot.description} onChange={(e) => shotUpdate(i, { description: e.target.value })} /></label>
            <label>镜头 <select value={camera.size} onChange={(e) => updateCamera({ size: e.target.value as typeof camera.size })}>
              {options(NOVICE_SHOT_SIZES.map((size) => ({ id: size, label: size })))}
            </select></label>
            <label>运镜 <select value={camera.move} onChange={(e) => updateCamera({ move: e.target.value as typeof camera.move })}>
              {options(MOVES)}
            </select></label>
            <label>拍摄角度 <select value={camera.angle} onChange={(e) => updateCamera({ angle: e.target.value as typeof camera.angle })}>
              {options(NOVICE_ANGLES.map((angle) => ({ id: angle, label: angle })))}
            </select></label>
            <label>画外台词（可选，不用中文） <input value={shot.line ?? ""} maxLength={200} onChange={(e) => shotUpdate(i, { line: e.target.value })} /></label>
            <label>字幕（可选） <input value={shot.caption} maxLength={200} onChange={(e) => shotUpdate(i, { caption: e.target.value })} /></label>
            <label>成片用几秒 <input type="number" required min={1} max={VIDEO_MAX_SEC} step="0.5" value={shot.useSeconds} onChange={(e) => shotUpdate(i, { useSeconds: Number(e.target.value) })} /></label>
            {form.shots.length > 1 ? <button type="button" className="nv-button" onClick={() => update({ shots: form.shots.filter((_, j) => j !== i) })}>移除第 {i + 1} 镜</button> : null}
          </fieldset>;
          })}
          <button type="button" className="nv-button" disabled={form.shots.length >= MAX_NOVICE_SHOTS} onClick={() => update({ shots: [...form.shots, { ...opening, beat: "", description: "" }] })}>加一个镜头</button>
        </>}
      </> : null}
      {step === 4 ? <>
        <p>{form.title} · {label(styles, form.style, "自由拍摄")} · {label(families, form.family, "不选家庭")} · {copy ? "模板场地" : label(scenes, form.scene, "未指定场地")}</p>
        <p className="nv-sub">共 {(copy ? selected?.shots : form.shots)?.length ?? 0} 镜 · 9:16 竖版。品牌标志沿用产品设置，可在专家模式集中调整。</p>
        <label>画质 <select value={form.resolution} onChange={(e) => update({ resolution: e.target.value as VideoResolution })}>{Object.keys(VIDEO_USD_PER_SEC).map((r) => <option key={r}>{r}</option>)}</select></label>
        <label><input type="checkbox" checked={form.sound} onChange={(e) => update({ sound: e.target.checked })} /> 加入声音（不要生成中文人声）</label>
      </> : null}
      {error ? <p role="alert" className="nv-error">{error}</p> : null}
      <div className="flex justify-between gap-2">
        {step ? <button className="nv-button" type="button" disabled={busy} onClick={() => { setStep(step - 1); setError(""); }}>上一步</button> :
          <Link className="nv-button" href={noviceHref(product.id)}>返回选产品</Link>}
        <button className="nv-primary" type="submit" disabled={busy || storyBusy || done}>{busy ? "正在保存…" : step === 4 ? "创建短片，查看自动摆位 →" : "下一步 →"}</button>
      </div>
    </form>
  </section>;
}
