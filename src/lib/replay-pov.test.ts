// 真实视频回放：「POV 送礼 · 2」6 镜的真实分镜文字，每次改代码都按全部免费规则重跑一遍。
// 这条视频上出过的问题（拍的人入镜、人撞进车、没人扶车、姿势不对）任何一条回来，测试就不过
import { test } from "node:test";
import assert from "node:assert/strict";
import { castLayout, clearOfProduct } from "@/lib/auto-cast";
import { guessFilmer } from "@/lib/families";
import { KB002_RIG } from "@/lib/figures";
import { autoLayout } from "@/lib/shorts-set";
import { defaultOperator, migrateOperator } from "@/lib/shorts-operator";
import { needsHolder, normalizeStage, type StagePose } from "@/lib/stage-rules";

const FAMILY = [
  { id: "daniel", name: "Daniel", age: 38, role: "father", kind: "adult" as const },
  { id: "aiko", name: "Aiko", age: 36, role: "mother", kind: "adult" as const },
  { id: "kai", name: "Kai", age: 4, role: "son", kind: "child" as const },
  { id: "keiko", name: "Keiko", age: 66, role: "grandmother", kind: "adult" as const },
];
const SHOTS = [
  "低角度，手机手持，轻微晃动，从侧面拍摄，产品在中间，人物在背景。 爸爸Daniel从车库门后推出系着红色蝴蝶结的白色KRIDDO平衡车，停在死胡同街道上，车头朝向镜头。妈妈Aiko和儿子Kai站在车道上，Kai瞪大眼睛，手指着车，嘴巴张开。",
  "中景，手机手持，从正面偏右拍摄，捕捉孩子跑向产品的动作。 Kai兴奋地跑向平衡车，双手抓住车把，妈妈Aiko在旁边笑着拍手，爸爸Daniel弯腰把蝴蝶结从车把上解下来，递给Kai。",
  "特写，手机手持，焦点在座椅调节处，轻微晃动。 爸爸Daniel的手调整平衡车座椅高度，按下快拆杆，座椅上下滑动，然后锁紧。妈妈Aiko的手在旁指着座椅高度指示线。",
  "中远景，手机手持，从侧面跟随拍摄，晃动明显，像家长边跑边拍。 Kai戴着黑色头盔，骑着平衡车在死胡同街道上滑行，双脚着地保持平衡，向前滑行几米后停下，回头对父母大笑。爸爸Daniel在后面小跑跟随，妈妈Aiko举着手机拍摄。",
  "中景，手机手持，从奶奶侧后方拍摄，捕捉Kai滑过和奶奶的反应。 在同一个街区的公园小径上，Kai骑着平衡车滑行， grandma Keiko坐在长椅上笑着鼓掌，妈妈Aiko站在旁边指着Kai，Kai回头对奶奶笑，然后继续向前滑行。",
  "中景，手机手持，从正面拍摄，捕捉一家人互动和产品靠墙状态。 爸爸Daniel蹲着帮Kai把平衡车靠墙放好，Kai还坐在座椅上舍不得下来，妈妈Aiko走过来摸摸Kai的头，一家三口在车库前，爸爸对镜头竖起大拇指。"
];
// 每镜：谁拿手机拍、3D 里每个人的姿势
const EXPECT: { filmer: string; poses: string }[] = [
  { filmer: "keiko", poses: "daniel/hold,aiko/stand,kai/point" },
  { filmer: "keiko", poses: "daniel/crouch,aiko/stand,kai/hold" },
  { filmer: "keiko", poses: "daniel/crouch,aiko/point" },
  { filmer: "aiko", poses: "daniel/stand,kai/ride" },
  { filmer: "daniel", poses: "aiko/point,kai/ride,keiko/sit" },
  { filmer: "keiko", poses: "daniel/crouch,aiko/stand,kai/ride" },
];

SHOTS.forEach((text, i) => {
  test(`回放 POV 送礼 · 2 #${i + 1}：拍的人不入镜、姿势对、没人撞车、车有人扶或有人骑`, () => {
    const filmer = guessFilmer(text, FAMILY as never);
    assert.equal(filmer, EXPECT[i].filmer, "拿手机拍的人");
    const cast = FAMILY.filter((m) => m.id !== filmer);
    const camera = text.split(" ")[0];
    const l = castLayout(autoLayout({ camera, description: text }, 2), text, cast as never, 0.8);
    assert.equal(l.figures!.map((f) => `${f.memberId}/${f.pose}`).join(","), EXPECT[i].poses, "姿势");
    const { doc } = normalizeStage({ bikeLift: 0, bikePitch: 0, bikeRoll: 0, bikeGround: 0, ...l } as unknown as StagePose, KB002_RIG, [], undefined, [], 0.8);
    assert.ok(!doc.figures.some((f) => f.memberId === filmer), "拍的人出现在画面里");
    assert.ok(!needsHolder(doc, KB002_RIG), "平衡车立着没人扶");
    assert.equal(clearOfProduct(doc.figures, doc.bikeYaw, 0.8).moved.length, 0, "有人撞进车里或叠在一起");
  });
});

test("回放 POV 送礼：新镜头不加手，旧左右手和自订配置迁移后不会复用旧 3D 图", () => {
  assert.equal(defaultOperator({ camera: "中景" }), "stand");
  assert.equal(defaultOperator({ camera: "低机位" }), "crouch");
  for (const [operator, pose] of [["stand+hand=point", "stand"], ["crouch+hand=wave+phoneL", "crouch"], ["free hand in foreground", "stand"], ["hand", "stand"]]) {
    const old = { operator, compFile: "old.png", frameJobId: "previous-frame" };
    const migrated = migrateOperator(old);
    assert.deepEqual(migrated, { operator: pose, compFile: null, frameJobId: "previous-frame" });
    assert.equal(migrateOperator(migrated), migrated);
  }
  assert.equal(migrateOperator({ operator: "sit", compFile: "comp-old-123.png" }).compFile, null);
  const clean = { operator: "stand", compFile: "comp-offcamera-new-123.png" };
  assert.equal(migrateOperator(clean), clean);
});
