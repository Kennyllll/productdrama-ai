"use client";

import type { SetLayout } from "@/lib/production-repo";
import { OP_POSES, parseOp, poseOf, type OpPose } from "@/lib/shorts-operator";

export function OperatorPicker({
  value,
  onChange,
  disabled,
  layout,
  onPose,
  scale = 1,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  layout?: SetLayout | null;
  /** 选了姿态后把机位高度设成这个姿态的默认值 */
  onPose?: (camH: number) => void;
  /** 拿手机的人身高 / 1.75 米：默认机位高度和合理范围跟着缩放 */
  scale?: number;
}) {
  const o = parseOp(value);
  const set = (pose: OpPose) => onChange(pose);
  const p = poseOf(o.pose);
  const camH = layout?.camPos[2];
  const off = camH !== undefined && (camH < p.lo * scale || camH > p.hi * scale);
  const fit = off ? OP_POSES.find((x) => camH! >= x.lo * scale && camH! <= x.hi * scale) : undefined;
  const box = "rounded border border-white/10 bg-neutral-950 px-2 py-1 text-sm text-white disabled:opacity-50";
  return (
    <div className="space-y-1 text-xs text-neutral-300">
      <div className="flex flex-wrap items-center gap-3">
        <select
          value={o.pose}
          disabled={disabled}
          onChange={(e) => {
            const id = e.target.value;
            set(id as OpPose);
            onPose?.(Math.round(poseOf(id as OpPose).camH * scale * 100) / 100);
          }}
          className={box}
        >
          {OP_POSES.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}拍
            </option>
          ))}
        </select>
      </div>
      <p className="text-sky-300">拍摄者只在镜头后说话，身体、手和胳膊都不入镜。</p>
      {off ? (
        <p className="flex flex-wrap items-center gap-2 text-amber-300">
          机位离地 {camH!.toFixed(2)} 米，不像{p.label}拍（一般 {p.lo}–{p.hi} 米）
          {fit && !disabled ? (
            <button type="button" className="rounded border border-amber-400/50 px-2 py-0.5 text-amber-200" onClick={() => set(fit.id)}>
              改成{fit.label}拍
            </button>
          ) : null}
          {onPose && !disabled ? (
            <button type="button" className="rounded border border-amber-400/50 px-2 py-0.5 text-amber-200" onClick={() => onPose(Math.round(p.camH * scale * 100) / 100)}>
              机位调到 {(p.camH * scale).toFixed(2)} 米
            </button>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
