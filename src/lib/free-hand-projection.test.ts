import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { buildFreeHand } from "@/components/shorts/scene-mesh";

type ScreenPoint = { x: number; y: number };

function screenPoints(root: THREE.Object3D, camera: THREE.PerspectiveCamera): ScreenPoint[] {
  const points: ScreenPoint[] = [];
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const position = node.geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      const p = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(node.matrixWorld).project(camera);
      points.push({ x: (p.x + 1) / 2, y: (1 - p.y) / 2 });
    }
  });
  return points;
}

function bounds(points: ScreenPoint[]) {
  assert.ok(points.length, "expected visible geometry");
  return {
    x0: Math.min(...points.map((p) => p.x)),
    x1: Math.max(...points.map((p) => p.x)),
    y0: Math.min(...points.map((p) => p.y)),
    y1: Math.max(...points.map((p) => p.y)),
  };
}

function inFrame(points: ScreenPoint[]) {
  return points.filter((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1);
}

test("拍摄者成人手在 18–50mm 的 9:16 画面中按底角裁切", () => {
  const aspect = 9 / 16;
  for (let lens = 18; lens <= 50; lens++) {
    const tanH = 18 / lens;
    const tanV = tanH / aspect;
    const camera = new THREE.PerspectiveCamera((2 * Math.atan(tanV) * 180) / Math.PI, aspect, 0.01, 10);
    camera.lookAt(0, 0, -1);
    camera.updateMatrixWorld(true);

    for (const side of [-1, 1] as const) {
      for (const act of ["point", "wave", "reach"] as const) {
        const hand = buildFreeHand(side, act, tanH, tanV);
        hand.updateMatrixWorld(true);
        const skin = hand.getObjectByName("skin");
        const visibleSkin = inFrame(screenPoints(skin!, camera));
        const box = bounds(visibleSkin);
        const palm = hand.getObjectByName("palm") as THREE.Mesh;
        const palmPoints = screenPoints(palm, camera);
        const palmVisible = inFrame(palmPoints);
        const palmScale = palm.getWorldScale(new THREE.Vector3());
        const palmRotation = palm.getWorldQuaternion(new THREE.Quaternion());
        const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(palmRotation).normalize();
        const palmNormal = new THREE.Vector3(0, 0, 1).applyQuaternion(palmRotation).normalize();
        const planeNormal = new THREE.Vector3().crossVectors(dir, palmNormal).normalize();
        const palmCenter = palm.getWorldPosition(new THREE.Vector3());
        const axisEnd = palmCenter.clone().addScaledVector(dir, 0.1);
        const palmCenterScreen = palmCenter.project(camera);
        const axisEndScreen = axisEnd.project(camera);
        const screenAngle = (Math.atan2(
          Math.abs(palmCenterScreen.y - axisEndScreen.y),
          Math.abs(palmCenterScreen.x - axisEndScreen.x) * aspect,
        ) * 180) / Math.PI;
        const expectedAngle = act === "wave" ? 60 : act === "reach" ? 33 : 45;
        assert.ok(palmScale.x * 2 >= 0.075 && palmScale.x * 2 <= 0.095, `${lens}mm ${act} palm world width is ${palmScale.x * 2}`);
        assert.ok(palmNormal.dot(new THREE.Vector3(0, 0, -1)) > 0.99, `${lens}mm ${act} palm back should face the lens`);
        assert.ok(Math.abs(screenAngle - expectedAngle) <= 3, `${lens}mm ${act} hand angle is ${screenAngle.toFixed(1)}°`);
        assert.ok(palmVisible.length > 0 && palmVisible.length < palmPoints.length, `${lens}mm ${act} palm should be partly cut by the frame`);
        assert.ok(box.x1 - box.x0 >= 0.05, `${lens}mm ${act} visible hand is too narrow: ${JSON.stringify(box)}`);
        assert.ok(box.x1 - box.x0 <= 0.125, `${lens}mm ${act} visible hand is too wide: ${JSON.stringify(box)}`);
        assert.ok(box.y1 - box.y0 <= 0.18, `${lens}mm ${act} visible hand is too tall: ${JSON.stringify(box)}`);
        assert.ok(box.y0 >= 0.65, `${lens}mm ${act} visible hand is not in the bottom 35%: ${JSON.stringify(box)}`);
        assert.ok(side < 0 ? box.x1 <= 0.45 : box.x0 >= 0.55, `${lens}mm ${act} visible hand is not on its outer side: ${JSON.stringify(box)}`);

        const fingers = hand.getObjectByName("fingers");
        assert.ok(inFrame(screenPoints(fingers!, camera)).length, `${lens}mm ${act} has no visible fingers`);
        for (let i = 0; i < 4; i++) {
          const finger = hand.getObjectByName(`finger-${i}`)!;
          const proximal = finger.getObjectByName("proximal") as THREE.Mesh;
          const distal = finger.getObjectByName("distal") as THREE.Mesh;
          assert.ok(inFrame(screenPoints(distal, camera)).length, `${lens}mm ${act} finger ${i} distal segment is outside the frame`);
          const proximalDir = new THREE.Vector3(0, 1, 0).applyQuaternion(proximal.getWorldQuaternion(new THREE.Quaternion())).normalize();
          const distalDir = new THREE.Vector3(0, 1, 0).applyQuaternion(distal.getWorldQuaternion(new THREE.Quaternion())).normalize();
          const deviation = (Math.asin(Math.abs(distalDir.dot(planeNormal))) * 180) / Math.PI;
          const curl = (Math.acos(THREE.MathUtils.clamp(proximalDir.dot(distalDir), -1, 1)) * 180) / Math.PI;
          assert.ok(deviation <= 15, `${lens}mm ${act} finger ${i} bends sideways by ${deviation.toFixed(1)}°`);
          assert.ok(distalDir.dot(palmNormal) > 0, `${lens}mm ${act} finger ${i} curls away from the palm`);
          if (act === "point" && i === 3) assert.ok(curl <= 10, `point index finger curls ${curl.toFixed(1)}°`);
          else if (act === "point") assert.ok(curl >= 90 && curl <= 110, `point curled finger bends ${curl.toFixed(1)}°`);
          else assert.ok(curl >= 15 && curl <= 30, `${act} finger curls ${curl.toFixed(1)}°`);
        }
        const thumb = hand.getObjectByName("thumb")!;
        const thumbDistal = thumb.getObjectByName("distal") as THREE.Mesh;
        const thumbDir = new THREE.Vector3(0, 1, 0).applyQuaternion(thumbDistal.getWorldQuaternion(new THREE.Quaternion())).normalize();
        const thumbDeviation = (Math.asin(Math.abs(thumbDir.dot(planeNormal))) * 180) / Math.PI;
        assert.ok(thumbDeviation <= 15, `${lens}mm ${act} thumb bends sideways by ${thumbDeviation.toFixed(1)}°`);
        assert.ok(thumbDir.dot(palmNormal) > 0, `${lens}mm ${act} thumb curls away from the palm`);

        const sleeve = hand.getObjectByName("sleeve");
        const sleevePoints = inFrame(screenPoints(sleeve!, camera));
        assert.equal(sleevePoints.length, 0, `${lens}mm ${act} sleeve should be fully outside the frame`);
      }
    }
  }
});
