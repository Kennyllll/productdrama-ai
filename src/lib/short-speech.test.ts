import assert from "node:assert/strict";
import { test } from "node:test";
import { migrateFilmerVoice } from "@/lib/filmer-voice";
import { hasChineseSpeech, migrateSpokenQuotes, shotHasChineseSpeech, SPOKEN_LANGUAGE_RULE } from "@/lib/short-speech";
import type { ShortShot } from "@/lib/shorts";

test("saved speech is migrated without translating Chinese scene directions or quoted labels", () => {
  const description = "孩子骑在车上。Maya在镜头后提醒孩子：「看这边」。画面保留「生日快乐」彩旗。";
  const expected = "孩子骑在车上。Maya在镜头后提醒孩子：「Look over here!」。画面保留「生日快乐」彩旗。";
  assert.equal(migrateSpokenQuotes(description), expected);
  const shot = { description, hook: { selfie: true, line: "你好！" }, checkNote: "旁白：“加油”" } as ShortShot;
  const fixed = migrateFilmerVoice(shot);
  assert.equal(fixed.description, expected);
  assert.equal(fixed.hook?.line, "Hi!");
  assert.equal(fixed.checkNote, "旁白：“You can do it!”");
  assert.equal(migrateFilmerVoice(fixed), fixed);
  assert.equal(shotHasChineseSpeech(fixed), false);
});

test("untranslated dialogue and requests to speak Chinese are blocked without guessing a translation", () => {
  for (const text of ["Maya says “明天带你的朋友来”", "妈妈说：今天去公园", "Narration: 这车真稳", "Speak in Mandarin", "请用中文配音"]) {
    assert.equal(hasChineseSpeech(text), true, text);
    assert.equal(migrateSpokenQuotes(text), text);
  }
  for (const text of ["Zoe双手握车把。", "镜头对准「红色」车身", "Maya says “Buenas tardes”", SPOKEN_LANGUAGE_RULE])
    assert.equal(hasChineseSpeech(text), false, text);
});
