import type { ReactNode } from "react";
import { ADVERSE_FUEL_SHOCK } from "@arg/sim";
import { formatDate } from "../sim/format";
import { IconAlert, IconClock, IconInfo, IconWarn } from "../shell/icons";

/** A donut gauge for a 0..1 value (load factor, market share). The label sits under it; the number sits inside. */
export function Ring({ value, label, title, tone }: { value: number | null; label: string; title?: string; tone?: "pos" | "neg" | "mid" }) {
  const r = 22, c = 2 * Math.PI * r;
  const v = value === null ? 0 : Math.max(0, Math.min(1, value));
  return (
    <div className="rc-ring" title={title}>
      <svg viewBox="0 0 56 56" aria-hidden="true">
        <circle cx="28" cy="28" r={r} className="rc-ring-track" />
        {value !== null && <circle cx="28" cy="28" r={r} className={`rc-ring-fill ${tone ?? ""}`} strokeDasharray={`${v * c} ${c}`} transform="rotate(-90 28 28)" />}
      </svg>
      <span className="rc-ring-v">{value === null ? "–" : `${Math.round(v * 100)}%`}</span>
      <span className="k">{label}</span>
    </div>
  );
}

/** Block hours the draft needs against what is free at the origin: one bar, red when it does not fit. */
export function HoursGauge({ needed, free, available, where, title }: { needed: number; free: number; available: number; where: string; title?: string }) {
  const f = Math.max(0, free);
  const scale = Math.max(needed, f, 1);
  const short = needed > f + 1e-9;
  return (
    <div className={`rc-hours ${short ? "short" : ""}`} title={title ?? `${where}: ${needed.toFixed(1)} block h/wk needed, ${f.toFixed(1)} of ${available.toFixed(1)} free`}
      role="img" aria-label={`Block hours at ${where}: ${needed.toFixed(1)} needed, ${f.toFixed(1)} free`}>
      <IconClock size={15} />
      <div className="rc-hours-bar">
        <span className="free" style={{ width: `${(f / scale) * 100}%` }} />
        <span className="need" style={{ width: `${(Math.min(needed, scale) / scale) * 100}%` }} />
      </div>
      <span className="rc-hours-v">{free < 0 ? <><b>{needed.toFixed(0)}</b> h · short {(-free).toFixed(0)}</> : <><b>{needed.toFixed(0)}</b>/{f.toFixed(0)} h</>}</span>
    </div>
  );
}

/** A one-line status chip. Detail goes in the tooltip, so the panel never shows a paragraph. */
export function Chip({ tone, children, title, role }: { tone: "warn" | "alert" | "info"; children: ReactNode; title?: string; role?: "alert" | "status" }) {
  const Icon = tone === "alert" ? IconAlert : tone === "warn" ? IconWarn : IconInfo;
  return <p className={`rc-chip ${tone}`} title={title} role={role}><Icon size={14} /><span>{children}</span></p>;
}

/**
 * The existing routes a change would fly fewer round trips on (the scheduler gives its aircraft hours to the change), with the company
 * effect and a way to keep them. Shown in the route creator and the route editor; the open/apply button then says it cuts flights.
 */
export function DisplacedBlock({ cuts, companyEffect, onProtect, usdSigned }: {
  cuts: { name: string; before: number; after: number }[]; companyEffect: number | null; onProtect: () => void; usdSigned: (v: number) => string;
}) {
  if (cuts.length === 0) return null;
  return (
    <div className="rc-displace" role="status" aria-label="Flights this change cuts">
      <IconWarn size={14} />
      <span className="rc-displace-t">
        Cuts {cuts.map((c, i) => <span key={c.name}>{i > 0 && " · "}<b className="rc-nw">{c.name} {c.before}→{c.after}</b></span>)} /wk
        {companyEffect !== null && <> · company {usdSigned(companyEffect)}/wk</>}
      </span>
      <button type="button" className="link-btn" onClick={onProtect} title="Lower this route's frequency so no other route loses flights">Keep them</button>
    </div>
  );
}

/**
 * One line of fuel exposure: what this route's fuel costs a week at today's price, and its profit if fuel rose 20% with everything
 * else held. Shown in the route creator and the route inspector, from the same evaluation as the profit above it.
 */
export function FuelCheck({ fuelWeekly, priceUsdPerGallon, day, profit, usd, usdSigned, onOpenFuel, compact }: {
  fuelWeekly: number; priceUsdPerGallon: number; day: number; profit: number; usd: (v: number) => string; usdSigned: (v: number) => string;
  /** One short line (the route creator): the price and date move to the tooltip. */
  compact?: boolean;
  /** Opens Finance › Fuel (the index and its 26-week trend). Absent where leaving the screen would lose work (the route creator). */
  onOpenFuel?: () => void;
}) {
  if (!(fuelWeekly > 0)) return null;
  const pct = Math.round(ADVERSE_FUEL_SHOCK * 100);
  const adverse = profit - ADVERSE_FUEL_SHOCK * fuelWeekly;
  const gal = "$" + priceUsdPerGallon.toFixed(2);
  const date = formatDate(day);
  const trendHint = onOpenFuel ? "" : " The price trend is in Finance › Fuel.";
  const tip = `Fuel is ${usd(fuelWeekly)} a week at ${gal} a gallon, the price on ${date}. At ${pct}% more, with passengers, fares and other costs held, profit is ${usdSigned(adverse)} a week.${trendHint}`;
  if (compact) return (
    <p className="rc-fuel compact" data-testid="fuel-check" title={tip}>
      <span className="k">Fuel</span> {usd(fuelWeekly)}/wk <span className="sep" aria-hidden="true">·</span> <span className="rc-nw">if fuel +{pct}%: <b className={adverse >= 0 ? "pos" : "neg"}>{usdSigned(adverse)}</b></span>
    </p>
  );
  return (
    <p className="rc-fuel" data-testid="fuel-check" title={`Fuel is ${usd(fuelWeekly)} a week at ${gal} a gallon, the price on ${date}. At ${pct}% more, with passengers, fares and other costs held, profit is ${usdSigned(adverse)} a week.${trendHint}`}>
      <span className="k">Fuel</span> {usd(fuelWeekly)}/wk at{" "}
      <span className="rc-nw">
        {onOpenFuel
          ? <button type="button" className="link-btn" data-testid="fuel-link" onClick={onOpenFuel} title="Open Finance › Fuel: the index and its trend">{gal}/gal</button>
          : <>{gal}/gal</>}
        {" "}<span className="dim">({date})</span>
      </span>
      <span className="sep" aria-hidden="true">·</span>
      <span className="rc-nw">+{pct}% fuel: <b className={adverse >= 0 ? "pos" : "neg"}>{usdSigned(adverse)}/wk</b></span>
    </p>
  );
}
