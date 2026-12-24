import type { ShortShot } from "@/lib/shorts";

export const SPOKEN_LANGUAGE_RULE = "All audible speech, including dialogue, narration and off-camera cues, must be in natural English unless the script explicitly supplies another non-Chinese spoken language. Never speak Chinese or read Chinese scene directions aloud. If no speech is scripted, do not invent any.";
export const SPEECH_BLOCK = "台词不能用中文。请改成英文或其他非中文台词，再生成。";
export const hasHan = (text: string) => /\p{Script=Han}/u.test(text);
export const hasChineseSpeech = (text: string) => {
  const source = text.replace(SPOKEN_LANGUAGE_RULE, "");
  return /\b(?:speak|speaks|speaking|say|says|said|talk|talks|dialogue|voiceover|speech)\b[^.!?\n]{0,55}\b(?:Chinese|Mandarin|Cantonese)\b|(?:用|讲|说)(?:中文|汉语|普通话|粤语)|(?:中文|汉语|普通话|粤语)(?:台词|对白|旁白|配音)/i.test(source) ||
    speechQuotes(source).some(hasHan) ||
    [...source.matchAll(/(?:台词|对白|画外音|旁白|说道|喊道|说|问|回答|提醒[^：:\n。]{0,8}|\b(?:says?|said|dialogue|narration|voice[- ]?over))\s*[：:]\s*([^\n。；;「『“"]+)/gi)].some((m) => hasHan(m[1]));
};

const speechCue = /(?:画外音|对白|台词|旁白|说道|喊|说|问|回答|提醒|鼓励|回应|呼唤)|\b(?:say|says|said|ask|asks|answer|answers|call|calls|whisper|whispers|shout|shouts|voice[- ]?over|dialogue|narration|line)\b/i;
const quoted = /「([^」\n]*)」|『([^』\n]*)』|“([^”\n]*)”|"([^"\n]*)"/g;
const spoken = (before: string, after: string) =>
  speechCue.test(before.split(/[。！？；!?;\n“”「」『』"]/).at(-1)?.slice(-70) ?? "") ||
  /^\s*(?:[,，]\s*)?(?:(?:he|she|they|[A-Z][a-z]+)\s+(?:said|says|asks)|(?:说道|喊道|是她说的))\b/i.test(after);

function speechQuotes(text: string) {
  return [...text.matchAll(quoted)].filter((m) => spoken(text.slice(0, m.index), text.slice(m.index + m[0].length))).map((m) => m.slice(1).find((v) => v !== undefined) ?? "");
}

const cues: Record<string, string> = {
  看这边: "Look over here!", 看这裡: "Look over here!", 看这里: "Look over here!", 看這邊: "Look over here!",
  看镜头: "Look at the camera!", 你好: "Hi!", 加油: "You can do it!", 太棒了: "Great job!",
  慢一点: "Slow down a little.", 小心: "Be careful!", 准备好了吗: "Are you ready?", 谢谢: "Thank you!",
};

export function migrateSpokenLine(line: string): string {
  return cues[line.trim().replace(/[。！？!?，,.]+$/g, "")] ?? line;
}

export function migrateSpokenQuotes(text: string): string {
  return text.replace(quoted, (whole: string, a: string, b: string, c: string, d: string, offset: number) => {
    if (!spoken(text.slice(0, offset), text.slice(offset + whole.length))) return whole;
    const line = a ?? b ?? c ?? d;
    return whole[0] + migrateSpokenLine(line) + whole.at(-1);
  });
}

export const SPEECH_FIELDS = ["description", "framePrompt", "motionPrompt", "camera", "productNote", "checkNote", "special"] as const;

export function shotHasChineseSpeech(s: ShortShot): boolean {
  return (s.hook?.selfie === true && hasHan(s.hook.line ?? "")) ||
    SPEECH_FIELDS.some((key) => hasChineseSpeech(s[key] ?? "")) ||
    (s.issues ?? []).some((i) => i.status !== "fixed" && hasChineseSpeech(i.text));
}
