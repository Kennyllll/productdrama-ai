import assert from "node:assert/strict";
import { test } from "node:test";
import { imageRetryUrl } from "@/lib/image-retry";

test("retry preserves the original asset route, parameters and fragment", () => {
  assert.equal(imageRetryUrl("/api/assets/asset", 42), "/api/assets/asset?retry=42");
  assert.equal(imageRetryUrl("/api/shorts/video?comp=shot&t=3#preview", 42), "/api/shorts/video?comp=shot&t=3&retry=42#preview");
});
