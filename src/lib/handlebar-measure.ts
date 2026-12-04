// T 形车把量出来查：看图 AI 只标点，偏没偏由平台按 3D 算
export type Pt = [number, number];

/** 立管接头沿横杆的位置：0 = 画面左边那个握把，1 = 右边那个。点是 0–1 坐标，aspect = 宽 / 高 */
export function jointAlong(a: Pt, b: Pt, joint: Pt, aspect: number): number {
  const [L, R] = a[0] <= b[0] ? [a, b] : [b, a];
  const k = 1 / (aspect || 1);
  const dx = R[0] - L[0];
  const dy = (R[1] - L[1]) * k;
  const n = dx * dx + dy * dy || 1;
  return ((joint[0] - L[0]) * dx + (joint[1] - L[1]) * k * dy) / n;
}

/** 允许的偏差：横杆长度的 10%（标点本身有误差） */
export const BAR_TOLERANCE = 0.1;

export function handlebarIssue(expected: number, seen: number): string | null {
  if (!Number.isFinite(expected) || !Number.isFinite(seen) || Math.abs(seen - expected) <= BAR_TOLERANCE) return null;
  const pct = (t: number) => Math.round(t * 100);
  return `车把立管没接在横杆正中间：按 3D，从画面左边的握把量起，立管应该接在横杆约 ${pct(expected)}% 的地方，图里在约 ${pct(seen)}%，两边把手不一样长`;
}

/** 平台已按 3D 量过立管接头、在误差内：看图 AI 自己说的「立管没接正中、横杆歪」不算，以量出来的为准 */
export const dropBarClaims = (issues: string[]) => issues.filter((x) => !/立管|横杆/.test(x));

/** 手握在握把上：拳头中心不能比握把内侧端（黑色握把和横杆交界）更靠中间超过横杆长度的 5% */
export const HAND_MARGIN = 0.05;

/** 画面左、右两个握把有没有被手握住。inner = 两个握把的内侧端，fists = 标出的拳头（没碰车把为 null） */
export function gripsHeld(a: Pt, b: Pt, inner: Pt[], fists: (Pt | null)[], aspect: number): [boolean, boolean] {
  const t = (p: Pt) => jointAlong(a, b, p, aspect);
  const [inL, inR] = inner.map(t).sort((x, y) => x - y);
  const ts = fists.filter((p): p is Pt => !!p).map(t);
  return [ts.some((x) => x <= inL + HAND_MARGIN), ts.some((x) => x >= inR - HAND_MARGIN)];
}

/** need = 3D 里放在握把上的手数 */
export function handIssue(need: number, held: [boolean, boolean]): string | null {
  const n = held.filter(Boolean).length;
  if (need <= 0 || n >= Math.min(2, need)) return null;
  if (need === 1) return "手没握在握把上：按 3D 有一只手该握在车把一头的握把上，图里两个握把都空着";
  const empty = !held[0] && !held[1] ? "两个握把都" : !held[0] ? "画面左边的握把" : "画面右边的握把";
  return `手没握在握把上：按 3D 两只手都该握在车把两头的握把上，图里${empty}空着（手握在中间的横杆上，或者没碰车把）`;
}
