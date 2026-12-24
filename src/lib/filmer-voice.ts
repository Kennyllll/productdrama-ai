import type { ShortShot } from "@/lib/shorts";
import { migrateSpokenLine, migrateSpokenQuotes, SPEECH_FIELDS } from "@/lib/short-speech";

export const FILMER_VOICE_RULE = "The camera operator is voice-only from behind the camera. Replace any intended visible gesture or action (pointing, waving, reaching, appearing) with a brief spoken cue serving the same story beat. Never put the operator or a body part in the picture; other cast members can still act normally.";

const role = /拍摄者|摄影者|拿手机的人|camera[- ](?:operator|person)|person (?:filming|holding the phone)|filmer/i;
const gesture = /入镜|出镜|露[出]?|手势|指向|指着|挥手|伸手|扶住|捂嘴|走进|挡住|按住|拿起|手掌|胳膊|手臂|(?:左|右|空着的)手|\b(?:point|wave|reach|step into|appear|grip|touch|block)\w*\b|\b(?:hands?|arms?|fingers?)\b/i;
const anonymous = /空着的[左右]?手|画面下方指向孩子的小手势|\bfree (?:left |right )?hand\b/i;
const voice = /镜头后(?:方)?(?:开口|说|用声音|提醒|鼓励|呼唤|回应)|(?:speaks?|says?|calls?|encourages?)\b.*(?:off[- ]camera|behind the camera)|(?:off[- ]camera|behind the camera).*\b(?:speaks?|says?|calls?|encourages?)/i;
export const hasFilmerVoice = (text: string) => voice.test(text);
const excluded = /不入镜|不出镜|不要.{0,12}(?:入镜|出镜)|不让.{0,14}(?:入镜|出镜)|\b(?:no|never|without)\b.{0,35}\b(?:hands?|arms?|appear|point|wave)\w*\b/i;
const factual = /^\s*拍摄者的手[：:]|手太大|宽度超过|占画面宽度/;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function rewriteFilmerVoice(text: string, name?: string, note = false): string {
  const named = name ? new RegExp(`(?<![a-z])${escape(name)}(?![a-z])`, "i") : undefined;
  return text.split(/([。！？；;，,!?]|\.(?!\d)|\n)/).map((part, i) => {
    if (i % 2 || !gesture.test(part) || excluded.test(part) || voice.test(part)) return part;
    if (!role.test(part) && !named?.test(part) && !anonymous.test(part)) return part;
    if (note && factual.test(part) && !/要小|保留|重做|改成|用食指/.test(part)) return part;
    const zh = /[\u3400-\u9fff]/.test(part);
    const guide = /指|伸手|\b(?:point|reach)/i.test(part);
    const greet = /挥手|\bwave/i.test(part);
    const who = named?.test(part) ? name : zh ? "拍摄者" : "The camera operator";
    const spoken = zh
      ? `${who}在镜头后${guide ? "开口提醒孩子：「Look over here!」" : greet ? "开口说：「Hi!」" : "用声音回应"}`
      : `${who} ${guide ? 'says “Look over here!”' : greet ? 'says “Hi!”' : "speaks briefly"} from behind the camera`;
    return part.replace(/\S[\s\S]*?\S(?=\s*$)|\S(?=\s*$)/, spoken);
  }).join("");
}

export function migrateFilmerVoice(shot: ShortShot, name?: string): ShortShot {
  let next = shot;
  const set = (patch: Partial<ShortShot>) => { next = { ...next, ...patch }; };
  for (const field of SPEECH_FIELDS) {
    const old = shot[field];
    if (typeof old !== "string") continue;
    const text = migrateSpokenQuotes(field === "special" ? old : rewriteFilmerVoice(old, name, field === "checkNote"));
    if (text !== old) set({ [field]: text });
  }
  if (shot.issues?.length) {
    const issues = shot.issues.map((issue) => {
      const text = migrateSpokenQuotes(rewriteFilmerVoice(issue.text, name, true));
      return text === issue.text ? issue : { ...issue, text };
    });
    if (issues.some((issue, i) => issue !== shot.issues![i])) set({ issues });
  }
  if (shot.hook?.selfie && shot.hook.line) {
    const line = migrateSpokenLine(shot.hook.line);
    if (line !== shot.hook.line) set({ hook: { ...shot.hook, line } });
  }
  return next;
}
