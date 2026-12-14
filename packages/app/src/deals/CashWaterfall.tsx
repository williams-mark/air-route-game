import { formatMoney } from "../sim/format";
import type { CashStep } from "./helpers";

/**
 * Horizontal waterfall of cash at closing. Each row is one step drawn from the running total before it to the one after; the last row
 * is the total. A dashed line marks the cash reserve, so "below the reserve" is visible rather than explained.
 */
export function CashWaterfall({ steps, reserveUsd }: { steps: CashStep[]; reserveUsd: number }) {
  const W = 520, row = 22, L = 190, R = 86, T = 4;
  const H = T + steps.length * row + 14;
  const ends = steps.flatMap((s) => [s.from, s.to]);
  const lo = Math.min(0, ...ends), hi = Math.max(reserveUsd, ...ends);
  const span = hi - lo || 1;
  const x = (v: number) => L + ((v - lo) / span) * (W - L - R);
  const total = steps[steps.length - 1]!;
  return (
    <svg className="chart deal-fall" viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label={`Cash at closing: ${steps.slice(0, -1).map((s) => `${s.label} ${formatMoney(s.usd, { sign: true })}`).join(", ")}; total ${formatMoney(total.to)}. Reserve ${formatMoney(reserveUsd)}.`}>
      {steps.map((s, i) => {
        const y = T + i * row;
        const a = x(Math.min(s.from, s.to)), b = x(Math.max(s.from, s.to));
        return (
          <g key={s.label} data-tone={s.tone}>
            <text x={L - 8} y={y + 15} textAnchor="end" className={`axis ${s.tone === "total" ? "fall-total" : ""}`}>{s.label}</text>
            <rect x={a} y={y + 4} width={Math.max(1.5, b - a)} height={row - 8} rx="1.5" className={`fall-${s.tone}`} />
            <text x={W - R + 6} y={y + 15} className={`axis fall-v ${s.tone === "neg" ? "neg" : s.tone === "total" ? "fall-total" : ""}`}>{s.tone === "total" ? formatMoney(s.to) : formatMoney(s.usd, { sign: true })}</text>
            {i < steps.length - 2 && <line x1={x(s.to)} x2={x(s.to)} y1={y + row - 4} y2={y + row + 4} className="grid" />}
          </g>
        );
      })}
      <line x1={x(reserveUsd)} x2={x(reserveUsd)} y1={T} y2={H - 12} className="fall-reserve" />
      <text x={x(reserveUsd)} y={H - 2} textAnchor="middle" className="axis">reserve {formatMoney(reserveUsd)}</text>
    </svg>
  );
}
