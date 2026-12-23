export type OpPose = "stand" | "crouch" | "sit";

/** camH = 选姿态时给的默认机位高度；lo–hi = 这个姿态拿手机的合理高度；back = 手机在身体前方多远 */
export const OP_POSES: { id: OpPose; label: string; en: string; camH: number; lo: number; hi: number; back: number }[] = [
  { id: "stand", label: "站着", en: "standing upright", camH: 1.35, lo: 1.2, hi: 1.85, back: 0.3 },
  { id: "crouch", label: "蹲着", en: "crouching down", camH: 0.75, lo: 0.3, hi: 1.0, back: 0.3 },
  { id: "sit", label: "坐在地上（只限室内）", en: "sitting on the ground with legs stretched out in front", camH: 0.6, lo: 0.3, hi: 0.85, back: 0.35 },
];

export function parseOp(op: string | undefined): { pose: OpPose } {
  const pose = (op ?? "").trim().split("+")[0];
  return { pose: OP_POSES.find((p) => p.id === pose)?.id ?? "stand" };
}

export const normalizeOperator = (op: string | undefined) => (op?.trim() ? parseOp(op).pose : "");

export function migrateOperator<T extends { operator?: string; compFile?: string | null }>(shot: T): T {
  const operator = normalizeOperator(shot.operator);
  const oldComp = !!shot.compFile && !shot.compFile.startsWith("comp-offcamera-");
  if ((!shot.operator || shot.operator === operator) && !oldComp) return shot;
  return { ...shot, operator, ...(oldComp ? { compFile: null } : {}) };
}

export const describeOp = (op: string | undefined) => poseOf(parseOp(op).pose).label;
export const poseOf = (p: OpPose) => OP_POSES.find((x) => x.id === p) ?? OP_POSES[0];
export const autoPose = (camH: number, outdoor = false): OpPose => (camH >= 1.2 ? "stand" : camH >= 0.5 || outdoor ? "crouch" : "sit");
export function parseOpAt(op: string | undefined, camH: number, outdoor = false): { pose: OpPose } {
  const pose = normalizeOperator(op) || autoPose(camH, outdoor);
  return { pose: outdoor && pose === "sit" ? "crouch" : pose };
}

export function defaultOperator(s: { camera?: string }): OpPose {
  return /低机位|低角度|地面|蹲|low angle|floor/i.test(s.camera ?? "") ? "crouch" : "stand";
}

export const OFF_CAMERA_RULE = "The camera operator always stays entirely behind the camera. No camera-person hands or arms in frame, not even at the edge or in a reflection. Do not copy or add any part of the camera operator even if visible in a reference or requested by old shot notes. The on-screen cast may still use their own hands normally.";
export const DIRECT_ADDRESS_RULE = "A mounted phone records an on-screen presenter speaking to the lens; the presenter does not hold or operate it. Keep the presenter's hands and arms below the crop.";
export const isFilmerHandIssue = (issue: string) => /^(?:拍摄者|出镜讲解者)的手[：:]/.test(issue);

export function withoutFilmerGestures(text: string): string {
  return text.split(/(?<=[。；;.!?！？,，])\s*/).filter((phrase) => {
    const operator = /拍摄者|镜头后|拿手机的人|\bfilmer\b|camera (?:operator|person)|person filming|behind (?:the )?(?:camera|phone)/i;
    const gesture = /手|胳膊|脚尖|影子|入镜|\b(?:hand|arm|fingers?|toes?|shadow|point|wave|reach)\w*\b/i;
    return !(operator.test(phrase) && gesture.test(phrase)) && !/空着的[左右]?手|\bfree (?:left |right )?hand\b|holds? the phone at arm.s length|taking a (?:front-camera )?selfie/i.test(phrase);
  }).join(" ").trim();
}

export function operatorPrompt(who?: string): string {
  return `${OFF_CAMERA_RULE}${who ? ` Camera operator (voice only, never visible): ${who}.` : ""}`;
}
