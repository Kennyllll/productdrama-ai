import assert from "node:assert/strict";
import { test } from "node:test";
import { isArkModel } from "./ark";
import { isFalModel } from "./fal-image";
import { REFERENCE_VIDEO_MODEL, referenceVideoInput, referenceVideoPrice } from "./reference-video";

test("grey-box video uses the Higgsfield model and a first-image plus video payload", () => {
  assert.equal(REFERENCE_VIDEO_MODEL, "bytedance/seedance-2.5/reference-to-video");
  assert.equal(isArkModel(REFERENCE_VIDEO_MODEL), false);
  assert.equal(isFalModel(REFERENCE_VIDEO_MODEL), false);
  assert.deepEqual(referenceVideoInput("follow motion", "https://hf.test/first", "https://hf.test/grey", 4, "9:16", false), {
    prompt: "follow motion", image_urls: ["https://hf.test/first"], video_urls: ["https://hf.test/grey"],
    duration: 4, resolution: "480p", aspect_ratio: "9:16", generate_audio: false,
  });
  assert.deepEqual(referenceVideoPrice(0.6, 4), { unit: 0.15, label: "Higgsfield 实时报价" });
  assert.equal(referenceVideoPrice(NaN, 4).unit * 4, 0.5548);
  assert.match(referenceVideoPrice(NaN, 4).label, /公示价/);
});
