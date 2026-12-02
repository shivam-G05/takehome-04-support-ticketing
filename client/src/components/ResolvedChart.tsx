import { useState } from "react";

/**
 * Tickets resolved per week: one series, so one hue and no legend (the card
 * title names it). Plain HTML columns; eight bars don't need a chart library.
 * Hover or focus a column for its value; the table view carries every value.
 */
const SERIES = "#257de0"; // categorical slot 1 / sequential blue
const GRID = "#e7e7e7";
const BASELINE = "#c2c2c2";
const PLOT_H = 180;

const weekLabel = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const labelOf = (week: string) => weekLabel.format(new Date(`${week}T00:00:00Z`));

/** A clean axis top and step: 1, 2 or 5 × 10^k. */
function niceScale(max: number): { top: number; step: number } {
  const raw = Math.max(1, max) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? raw;
  const niceStep = Math.max(1, step);
  return { top: Math.max(niceStep, Math.ceil(max / niceStep) * niceStep), step: niceStep };
}

export function ResolvedChart({ data }: { data: { week: string; count: number }[] }) {
  const [active, setActive] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const { top, step } = niceScale(Math.max(...data.map((d) => d.count)));
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step);
  const last = data.length - 1;

  if (showTable) {
    return (
      <div className="space-y-2">
        <table className="w-full text-sm tabular-nums">
          <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="py-1">Week of</th>
              <th className="py-1 text-right">Resolved</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.week} className="border-t border-slate-100">
                <td className="py-1">{labelOf(d.week)}</td>
                <td className="py-1 text-right">{d.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <button type="button" className="text-xs text-slate-500 underline" onClick={() => setShowTable(false)}>
          Show chart
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex">
        {/* Y axis */}
        <div className="relative w-8 shrink-0 text-right text-xs tabular-nums text-slate-500" style={{ height: PLOT_H }}>
          {ticks.map((t) => (
            <span key={t} className="absolute right-2 translate-y-1/2" style={{ bottom: (t / top) * PLOT_H }}>
              {t}
            </span>
          ))}
        </div>
        {/* Plot */}
        <div className="relative flex-1" style={{ height: PLOT_H }}>
          {ticks.map((t) => (
            <div
              key={t}
              className="absolute inset-x-0"
              style={{ bottom: (t / top) * PLOT_H, borderTop: `1px solid ${t === 0 ? BASELINE : GRID}` }}
            />
          ))}
          <div className="absolute inset-0 flex items-end">
            {data.map((d, i) => {
              const h = (d.count / top) * PLOT_H;
              return (
                <div
                  key={d.week}
                  tabIndex={0}
                  role="img"
                  aria-label={`Week of ${labelOf(d.week)}: ${d.count} resolved`}
                  onMouseEnter={() => setActive(i)}
                  onMouseLeave={() => setActive(null)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  // The whole band is the hit target, not just the painted column.
                  className="relative flex h-full flex-1 cursor-default items-end justify-center outline-none focus-visible:bg-slate-100"
                >
                  {/* Value on the cap: only the current week, the one people ask about. */}
                  {i === last && (
                    <span className="absolute text-xs font-semibold text-slate-800" style={{ bottom: h + 4 }}>
                      {d.count}
                    </span>
                  )}
                  {d.count > 0 && (
                    <div
                      style={{ height: h, width: 24, background: SERIES, opacity: active === null || active === i ? 1 : 0.55 }}
                      className="rounded-t"
                    />
                  )}
                  {active === i && (
                    <div
                      role="tooltip"
                      className="pointer-events-none absolute z-10 whitespace-nowrap rounded border border-slate-200 bg-white px-2 py-1 text-xs shadow"
                      style={{ bottom: h + 22 }}
                    >
                      <strong className="text-sm text-slate-900">{d.count}</strong>{" "}
                      <span className="text-slate-500">resolved · week of {labelOf(d.week)}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {/* X axis */}
      <div className="ml-8 flex text-xs text-slate-500">
        {data.map((d, i) => (
          <span key={d.week} className="flex-1 text-center">
            {i === last ? "This week" : labelOf(d.week)}
          </span>
        ))}
      </div>
      <button type="button" className="text-xs text-slate-500 underline" onClick={() => setShowTable(true)}>
        Show as table
      </button>
    </div>
  );
}
