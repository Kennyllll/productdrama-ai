import assert from "node:assert/strict";
import { test } from "node:test";
import { hasFilmerVoice, migrateFilmerVoice, rewriteFilmerVoice } from "@/lib/filmer-voice";
import { shotSound, type ShortShot } from "@/lib/shorts";

test("legacy camera gestures become spoken cues; the child's own action stays", () => {
  const shot = {
    description: "Maya在镜头后用手机拍摄，空着的左手在画面下方指向孩子。Zoe双手握住车把。",
    framePrompt: "Maya's left hand points toward the child. Zoe holds the grips.",
    checkNote: "重做：拍摄者用食指指向孩子。",
  } as ShortShot;
  const fixed = migrateFilmerVoice(shot, "Maya");
  assert.match(fixed.description, /镜头后开口提醒孩子.*Zoe双手握住车把/);
  assert.match(fixed.framePrompt, /Maya says .* behind the camera\. Zoe holds the grips/);
  assert.ok(hasFilmerVoice(fixed.checkNote));
  assert.equal(shotSound({}, fixed), true);
  assert.equal(shotSound({ sound: false }, fixed), false);
  assert.equal(migrateFilmerVoice(fixed, "Maya"), fixed);
});

test("voice, negative instructions, and factual QA are not treated as new gestures", () => {
  for (const text of [
    "Maya在镜头后说：「双手握车把」。",
    "Never show the filmer's arms.",
    "拍摄者的手：画面里露出了拍摄者的手或胳膊。",
    "Zoe waves and smiles.",
  ]) assert.equal(rewriteFilmerVoice(text, "Maya", true), text);
});
