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
