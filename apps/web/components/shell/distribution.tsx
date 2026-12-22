"use client";
export const colors = [
  "#00897b",
  "#4874cf",
  "#d68a28",
  "#8964ba",
  "#c74a62",
  "#2f8fb8",
];
export function Distribution({
  groups,
  total,
  selected,
  choose,
}: {
  groups: [string, number][];
  total: number;
  selected: string;
  choose: (value: string) => void;
}) {
  return (
    <div
      className="flex min-w-0 flex-wrap items-center justify-center gap-5"
      role="group"
      aria-label="Distribución por estado"
    >
      <div className="relative size-32 shrink-0">
        <svg
          viewBox="0 0 128 128"
          className="size-full -rotate-90"
          aria-hidden="true"
        >
          <circle
            cx="64"
            cy="64"
            r="53"
            fill="none"
            stroke="#e9eff4"
            strokeWidth="13"
          />
          {groups.map(([s, n], i) => {
            if (!n || !total) return null;
            const length = (n * 100) / total;
            const start =
              (groups.slice(0, i).reduce((sum, [, value]) => sum + value, 0) *
                100) /
              total;
            return (
              <circle
                key={s}
                cx="64"
                cy="64"
                r="53"
                pathLength="100"
                fill="none"
                stroke={colors[i % colors.length]}
                strokeWidth={selected === s ? 17 : 13}
                strokeDasharray={`${Math.max(0.2, length - (length < 100 ? 0.8 : 0))} 100`}
                strokeDashoffset={-start}
                className="transition-all duration-300 motion-reduce:transition-none"
                opacity={
                  selected &&
                  selected !== s &&
                  groups.some(([k]) => k === selected)
                    ? 0.35
                    : 1
                }
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 grid content-center text-center">
          <strong className="text-3xl font-semibold tracking-tight tabular-nums">
            {total}
          </strong>
          <span className="text-xs text-slate-500">Total</span>
        </div>
      </div>
      <div className="grid min-w-36 flex-1 gap-1">
        {groups.map(([s, n], i) => (
          <button
            key={s}
            type="button"
            aria-pressed={selected === s}
            onClick={() => choose(selected === s ? "" : s)}
            className="flex items-center gap-2 rounded-md p-2 text-left text-xs hover:bg-slate-100 aria-pressed:bg-teal-50 aria-pressed:ring-1 aria-pressed:ring-teal-500"
          >
            <span
              className="size-2.5 shrink-0 rounded-[3px]"
              style={{ background: colors[i % colors.length] }}
            />
            <span className="flex-1 first-letter:uppercase">{s}</span>
            <b className="tabular-nums">{n}</b>
            <span className="w-9 text-right text-slate-500">
              {total ? Math.round((100 * n) / total) : 0}%
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
