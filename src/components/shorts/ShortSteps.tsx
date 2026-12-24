import Link from "next/link";

const steps = ["选产品", "开始做", "看成片", "下载"];

export function ShortSteps({ current }: { current: 1 | 2 | 3 | 4 }) {
  return (
    <nav aria-label="做片步骤">
      <ol className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        {steps.map((label, i) => (
          <li key={label} aria-current={i + 1 === current ? "step" : undefined} className={`rounded-lg border px-3 py-2 ${i + 1 === current ? "border-amber-400/60 bg-amber-400/10 font-semibold text-amber-200" : "border-white/10 text-neutral-400"}`}>
            <span aria-hidden="true" className="mr-2">{i + 1}</span>
            {i === 0 && current !== 1 ? <Link className="underline underline-offset-4 hover:text-white" href="/dashboard">{label}</Link> : label}
          </li>
        ))}
      </ol>
    </nav>
  );
}
