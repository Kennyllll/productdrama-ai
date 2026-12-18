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

test("拍摄者手在 18–50mm 的 9:16 画面中小而贴近底角", () => {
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
        const box = bounds(screenPoints(skin!, camera));

        assert.ok(box.x0 >= 0 && box.x1 <= 1, `${lens}mm ${act} hand leaves the frame horizontally: ${JSON.stringify(box)}`);
        assert.ok(box.y0 >= 0 && box.y1 <= 1, `${lens}mm ${act} hand leaves the frame vertically: ${JSON.stringify(box)}`);
        assert.ok(box.x1 - box.x0 <= 0.18, `${lens}mm ${act} hand is too wide: ${JSON.stringify(box)}`);
        assert.ok(box.y1 - box.y0 <= 0.15, `${lens}mm ${act} hand is too tall: ${JSON.stringify(box)}`);
        assert.ok(box.y0 >= 0.65, `${lens}mm ${act} hand is not entirely in the bottom 35%: ${JSON.stringify(box)}`);
        assert.ok(side < 0 ? box.x1 <= 0.45 : box.x0 >= 0.55, `${lens}mm ${act} hand is not on its outer side: ${JSON.stringify(box)}`);

        const sleeve = hand.getObjectByName("sleeve");
        const sleevePoints = screenPoints(sleeve!, camera).filter((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1);
        assert.ok(sleevePoints.length, `${lens}mm ${act} hand should show a little cuff`);
        const cuff = bounds(sleevePoints);
        assert.ok(cuff.y1 - cuff.y0 <= 0.1, `${lens}mm ${act} sleeve shows too much: ${JSON.stringify(cuff)}`);
      }
    }
  }
});
