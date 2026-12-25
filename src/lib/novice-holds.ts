import { BIKE_HOLDS, figureDims, handReach, presetPose, rideOf, rigLocal, type BikeHold, type FigureSpec, type P3, type ProductRig } from "@/lib/figures";
import { gripCount, productPoint, touchesSeat, type StagePose } from "@/lib/stage-rules";

export const HOLD_OPTIONS = {
  push: { label: "同向双手扶车把", hint: "站在车把后方，双脚踩地，和车朝同一方向", en: "stands behind the handlebar facing the bike's direction, feet on the ground and both hands on the end grips" },
  front: { label: "车头前双手扶车把", hint: "站在前轮前方或斜前侧，面向车，双手各扶一个握把", en: "stands at the front wheel facing the bike, feet on the ground and both hands on the end grips" },
  "grip-seat": { label: "一手扶车把、一手扶车座", hint: "站在车旁，一手扶近侧握把，一手扶车座", en: "stands beside the bike, one hand on the near handlebar grip and the other on the saddle" },
  "one-hand": { label: "单手扶车把", hint: "站在车旁，只扶近侧握把，另一手自然放下", en: "stands beside the bike, one hand on the near handlebar grip and the free arm relaxed at their side" },
} satisfies Record<BikeHold, { label: string; hint: string; en: string }>;

export function requestedHold(text: string): BikeHold | undefined {
  const explicit = BIKE_HOLDS.find((variant) => text.includes(HOLD_OPTIONS[variant].label));
  if (explicit) return explicit;
  if (/车把|把手|握把/.test(text) && /车座|座垫|坐垫/.test(text) && /一[只隻]?手|另[一只隻]+手/.test(text)) return "grip-seat";
  if (/单手|一[只隻]?手/.test(text) && /车把|握把|把手/.test(text)) return "one-hand";
  if (/推(?:着|动|出)?(?:平衡车|自行车|三轮车|车|产品)|同向/.test(text)) return "push";
  if (/(?:车头|前轮)(?:前面|前方|前)|面向车/.test(text) && /扶|握|抓/.test(text)) return "front";
}

const HANDS = ["handL", "handR"] as const;
const deg = (n: number) => n * 180 / Math.PI;
const rad = (n: number) => n * Math.PI / 180;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function holdHasContact(f: FigureSpec, stage: StagePose, rig: ProductRig) {
  const grips = gripCount(f, stage, rig);
  return f.bikeHold === "grip-seat" ? grips === 1 && touchesSeat(f, stage, rig)
    : grips === (f.bikeHold === "one-hand" ? 1 : 2);
}

export function holdPosture(f: FigureSpec, rig: ProductRig) {
  const d = figureDims(f.kind, f.h);
  const p = { ...presetPose(f.kind, "stand", rideOf(rig), f.h), ...f.custom };
  const active = HANDS.filter((hand) => f.custom?.[hand]);
  const twist = Math.max(0, ...active.map((hand) => {
    const lateral = p[hand][0] - p.hip[0] - (hand === "handL" ? d.sh : -d.sh);
    return Math.abs(deg(Math.atan2(lateral, p[hand][2] - p.hip[2])));
  }));
  return {
    lean: deg(p.lean),
    twist,
    reach: Math.max(0, ...HANDS.map((hand) => 1 - (handReach(f, hand, rideOf(rig)) + .001) / (d.ua + d.fa))),
    planted: (f.lift ?? 0) < .01 && [p.footL, p.footR].every((foot) => Math.abs(foot[1] - d.ankle) < .004 &&
      Math.hypot(foot[0] - (foot === p.footL ? d.hipW : -d.hipW), foot[1] - p.hip[1], foot[2] - p.hip[2]) < d.thigh + d.shin),
    crossed: active.some((hand) => p[hand][0] * (hand === "handL" ? 1 : -1) < -.01),
  };
}

export function naturalHold(posture: ReturnType<typeof holdPosture>) {
  return posture.lean >= 0 && posture.lean <= 16 && posture.twist <= 47 && posture.reach <= .95 && posture.planted && !posture.crossed;
}

export function placeNaturalHold(stage: StagePose, who: FigureSpec, rig: ProductRig, [length, , width]: readonly [number, number, number], clear: (f: FigureSpec) => boolean): FigureSpec | undefined {
  if (!stage.bike) return;
  const [bx, by] = stage.bike;
  const d = figureDims(who.kind, who.h);
  const targets = [productPoint(stage, rigLocal(rig, "gripL")), productPoint(stage, rigLocal(rig, "gripR"))];
  const seat = productPoint(stage, rigLocal(rig, "seat"));
  const bikeAngle = rad(stage.bikeYaw);
  const alongside = (along: number, side: number) => [bx - Math.sin(bikeAngle) * along + Math.cos(bikeAngle) * side,
    by + Math.cos(bikeAngle) * along + Math.sin(bikeAngle) * side] as const;
  const requested = requestedHold(who.action ?? "");
  for (const variant of new Set<BikeHold>([requested ?? "front", "front", "push", "grip-seat", "one-hand"])) {
    let best: { f: FigureSpec; score: number } | undefined;
    const distances = variant === "push" ? [.08, .10, .103, .106, .11, .12, .13, .17, .21, .25, .30, .34, .36, .38, .42, .49]
      : [.08, .10, .13, .17, .21, .25, .30, .34, .36, .38, .42, .49];
    for (const distance of distances.map((n) => n * d.H)) {
      for (const direction of variant === "push" ? [0] : variant === "front" ? [0, 1, -1, 1.45, -1.45] : [1, -1]) {
        for (const shift of variant === "push" || variant === "front" && !direction ? [0] : [0, -.07, .07]) {
          const bothGrips = variant === "push" || variant === "front";
          const along = variant === "push" ? rig.gripFwd - distance : variant === "front"
            ? direction ? rig.gripFwd + distance * .8 + shift * d.H : Math.max(length / 2 + .07, rig.gripFwd + distance)
            : (variant === "grip-seat" ? (rig.gripFwd - rig.seatBack) / 2 : rig.gripFwd) + shift * d.H;
          const lateral = variant === "front" ? Math.max(width * .32, distance * .6) : rig.gripX + distance;
          for (const offset of variant === "push" ? [0, -.025, .025] : [0, -.025 * d.H, .025 * d.H]) {
            const [x, y] = alongside(along, direction * lateral + offset);
            const near = targets.reduce((a, b) => Math.hypot(a[0] - x, a[2] + y) < Math.hypot(b[0] - x, b[2] + y) ? a : b);
            const contacts = bothGrips ? targets : variant === "grip-seat" ? [near, seat] : [near];
            const nominalYaw = variant === "push" ? -stage.bikeYaw
              : deg(Math.atan2(contacts.reduce((n, p) => n + p[0] - x, 0), contacts.reduce((n, p) => n - p[2] - y, 0)));
            for (const turn of [0, -10, 10]) {
              const yaw = nominalYaw + turn;
              const th = Math.PI - rad(yaw);
              const hands = contacts.map(([gx, gy, gz]): P3 => {
                const dx = gx - x, dz = gz + y;
                return [r3(dx * Math.cos(th) - dz * Math.sin(th)), r3(gy), r3(dx * Math.sin(th) + dz * Math.cos(th))];
              }).sort((a, b) => b[0] - a[0]);
              const [left, right] = hands.length === 2 ? hands : hands[0][0] >= 0 ? [hands[0], undefined] : [undefined, hands[0]];
              const spread = variant === "push" ? Math.max(d.hipW * 1.7, width * .1 + d.H * .086) : d.hipW * 1.2;
              for (const lean of [.05, .14, .22, .27]) for (const hip of [.49, .48, .465, .45, .42, .39, .36, .345, .33, .315, .30, .27, .24]) {
                for (const [extraWidth, step] of [[0, 0], [.022, 0], [0, .05], [0, -.05]]) {
                  const custom = { hip: [0, r3(hip * d.H), 0] as P3, lean,
                    footL: [spread + extraWidth * d.H, d.ankle, (lean * .16 + step) * d.H] as P3,
                    footR: [-spread - extraWidth * d.H, d.ankle, (lean * .16 - step) * d.H] as P3,
                    ...(left && { handL: left }), ...(right && { handR: right }) };
                  const f: FigureSpec = { ...who, pose: variant === "one-hand" ? "stand" : "hold", dx: r3(x - bx), dy: r3(y - by), yaw: r3(yaw), lift: 0, custom, bikeHold: variant };
                  const p = holdPosture(f, rig);
                  if (!naturalHold(p)) continue;
                  const score = 3 * Math.abs(.48 - hip) + lean + Math.abs(p.reach - .82) * .8 + p.twist / 220 +
                    .12 * Math.min(2, Math.hypot(f.dx - who.dx, f.dy - who.dy)) + extraWidth + Math.abs(step) + Math.abs(turn) / 500;
                  if ((!best || score < best.score) && holdHasContact(f, stage, rig) && clear(f)) best = { f, score };
                }
              }
            }
          }
        }
      }
    }
    if (best) return best.f;
  }
}
