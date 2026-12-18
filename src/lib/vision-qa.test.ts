import { test } from "node:test";
import assert from "node:assert/strict";
import { FILMER_HAND_FRAME_CHECK, FILMER_HAND_VIDEO_CHECK, frameProductIssues } from "./vision-qa";

const bad = (part: string, note = "") => ({ part, visible: "clear", same: "no", note });

test("rule #1 product issues need a majority of looks", () => {
  const runs = [[bad("seat backrest", "靠背没有孔")], [bad("Seat backrest ", "靠背是实心的")], [bad("handlebar stem", "立管是直的")]];
  assert.deepEqual(frameProductIssues(runs), ["靠背没有孔"]);
});

test("hidden, unclear or unsure parts never fail rule #1", () => {
  const runs = [0, 1, 2].map(() => [
    { part: "seat backrest", visible: "partly", same: "no", note: "看不到孔" },
    { part: "pedals and cranks", visible: "clear", same: "unsure", note: "" },
    { part: "wheels", visible: "clear", same: "yes", note: "" },
  ]);
  assert.deepEqual(frameProductIssues(runs), []);
});

test("one look counts once per part and falls back to the part name", () => {
  assert.deepEqual(frameProductIssues([[bad("logo"), bad("logo")], [bad("logo")], []]), ["logo和实物不一样"]);
  assert.deepEqual(frameProductIssues([[bad("logo")], "junk", null]), []);
});

test("首帧和视频质检保留允许的拍摄者手，并报告不自然的手", () => {
  assert.match(FILMER_HAND_FRAME_CHECK, /拍摄者的手：/);
  assert.match(FILMER_HAND_FRAME_CHECK, /one fifth/);
  assert.match(FILMER_HAND_FRAME_CHECK, /long forearm or sleeve/);
  assert.match(FILMER_HAND_FRAME_CHECK, /sharp or CGI-clean/);
  assert.match(FILMER_HAND_FRAME_CHECK, /unnaturally bent fingers/);
  assert.match(FILMER_HAND_FRAME_CHECK, /floats, or does not enter from the frame edge/);
  assert.match(FILMER_HAND_FRAME_CHECK, /Count the thumb and fingers: more than 5 digits is always an issue/);
  assert.match(FILMER_HAND_FRAME_CHECK, /拍摄者的手：手指数量不对（数到 N 根）/);
  assert.match(FILMER_HAND_FRAME_CHECK, /cut off by the frame edge or hidden behind the hand or an object/);
  assert.match(FILMER_HAND_VIDEO_CHECK, /拍摄者的手：/);
  assert.match(FILMER_HAND_VIDEO_CHECK, /In every supplied frame count its thumb and fingers: more than 5 digits is always an issue/);
  assert.match(FILMER_HAND_VIDEO_CHECK, /拍摄者的手：第 X 秒手指数量不对（N 根）/);
  assert.match(FILMER_HAND_VIDEO_CHECK, /a count that changes between frames/);
  assert.match(FILMER_HAND_VIDEO_CHECK, /not explained by a digit cut off by the frame edge or hidden behind the hand or an object/);
  assert.match(FILMER_HAND_VIDEO_CHECK, /stiff or robotic, frozen in place, jerks or morphs/);
  assert.match(FILMER_HAND_VIDEO_CHECK, /grows or moves toward the lens/);
});
