import { useEffect, useMemo, useSyncExternalStore } from "react";
import { fuelFocusPending, fuelFocusSeq, markFuelFocusHandled, subscribeFuelFocus } from "./financeFocus";
import { ADVERSE_FUEL_SHOCK, CREDIT_PARAMS, DIVERSITY_PARAMS, dayToDate, daysInMonth, fuelExposure, maintenanceEnabled, valuationBridge, VALUATION_PARAMS, type ValuationPoint } from "@arg/sim";
import { monthly, type CostKey, type DayRecord, type MonthRecord } from "../sim/finance";
import { formatDate, formatMoney, formatMonthYear } from "../sim/format";
import { bridge, useSimSelector } from "../sim/useSim";
import { Flap } from "../ui/Flap";

const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CHART_MONTHS = 24;

function ProfitChart({ months }: { months: MonthRecord[] }) {
  const W = 760, H = 240, L = 56, R = 12, T = 14, B = 34;
  const shown = months.slice(-CHART_MONTHS);
  const vals = shown.map((m) => m.profit);
  const max = Math.max(...vals, 0), min = Math.min(...vals, 0);
  const span = max - min || 1;
  const y = (v: number) => T + ((max - v) / span) * (H - T - B);
  const bw = (W - L - R) / Math.max(shown.length, 6);
  const ticks = [min, (min + max) / 2, max];
  const last = shown[shown.length - 1];
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Profit by month, ${shown[0]?.label} to ${last?.label}. Range ${formatMoney(min)} to ${formatMoney(max)}.`}>
      {ticks.map((t, i) => (
        <g key={i}>
          <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="grid" />
          <text x={L - 8} y={y(t) + 4} textAnchor="end" className="axis">{formatMoney(t)}</text>
        </g>
      ))}
      <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} className="zero" />
      {shown.map((m, i) => {
        const partial = m === last && m.days < 28;
        return (
          <g key={m.index}>
            <rect x={L + i * bw + bw * 0.18} width={bw * 0.64} y={Math.min(y(m.profit), y(0))} height={Math.max(1, Math.abs(y(m.profit) - y(0)))} rx="2"
              className={m.profit >= 0 ? "bar-pos" : "bar-neg"} opacity={partial ? 0.55 : 1}>
              <title>{`${m.label}${partial ? " (so far)" : ""}: ${formatMoney(m.profit, { sign: true })}`}</title>
            </rect>
            <text x={L + i * bw + bw / 2} y={H - 18} textAnchor="middle" className="axis">{SHORT[m.month]}</text>
            {(m.month === 0 || i === 0) && <text x={L + i * bw + bw / 2} y={H - 4} textAnchor="middle" className="axis">{m.year}</text>}
          </g>
        );
      })}
    </svg>
  );
}

function CashChart({ ledger }: { ledger: DayRecord[] }) {
  const W = 760, H = 150, L = 56, R = 12, T = 12, B = 22;
  // Thin to about 240 points.
  const step = Math.max(1, Math.ceil(ledger.length / 240));
  const pts = ledger.filter((_, i) => i % step === 0 || i === ledger.length - 1);
  const vals = pts.map((p) => p.cash);
  const max = Math.max(...vals), min = Math.min(...vals);
  const pad = (max - min) * 0.1 || 1e6;
  const lo = min - pad, hi = max + pad;
  const x = (i: number) => L + (i / Math.max(1, pts.length - 1)) * (W - L - R);
  const y = (v: number) => T + ((hi - v) / (hi - lo)) * (H - T - B);
  const line = pts.map((p, i) => `${x(i).toFixed(1)},${y(p.cash).toFixed(1)}`).join(" ");
  const ticks = [lo + pad, (lo + hi) / 2, hi - pad];
  const first = dayToDate(ledger[0]!.day), last = dayToDate(ledger[ledger.length - 1]!.day);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Cash balance from ${formatMoney(vals[0]!)} to ${formatMoney(vals[vals.length - 1]!)}.`}>
      {ticks.map((t, i) => (
        <g key={i}>
          <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="grid" />
          <text x={L - 8} y={y(t) + 4} textAnchor="end" className="axis">{formatMoney(t)}</text>
        </g>
      ))}
      <polyline points={line} fill="none" className="cash-line" strokeWidth="2" strokeLinejoin="round" />
      <text x={L} y={H - 4} className="axis">{SHORT[first.month]} {first.year}</text>
      <text x={W - R} y={H - 4} textAnchor="end" className="axis">{SHORT[last.month]} {last.year}</text>
    </svg>
  );
}

const COLS: Array<[string, (m: MonthRecord) => number, CostKey | null]> = [
  ["Tickets", (m) => m.revenue - m.income, null],
  ["Card & Wi-Fi", (m) => m.income, null],
  ["Fuel", (m) => -m.by.fuel, "fuel"],
  ["Crew", (m) => -m.by.crew, "crew"],
  ["Maintenance", (m) => -m.by.maintenance, "maintenance"],
  ["Airport fees", (m) => -m.by.fees, "fees"],
  ["Sales & overhead", (m) => -m.by.sales, "sales"],
  ["Fleet & corporate", (m) => -m.by.fleet, "fleet"],
  ["Fleet types", (m) => -m.by.diversity, "diversity"],
  ["Service & loyalty", (m) => -m.by.service, "service"],
  ["Interest", (m) => -m.by.interest, "interest"],
  ["Profit", (m) => m.profit, null],
];

/** The credit line: limit, how much of it is drawn, interest, and where the delivery balances on open orders leave it. */
function CreditPanel() {
  const credit = useSimSelector((s) => s.credit);
  const cash = useSimSelector((s) => s.cash);
  if (!credit) return null;
  const used = credit.limitUsd > 0 ? Math.min(1, credit.drawnUsd / credit.limitUsd) : 0;
  const tone = credit.drawnUsd > credit.limitUsd ? "over" : used >= 0.75 ? "warn" : "";
  return (
    <section className="panel-box" aria-label="Credit line">
      <h2>Credit line</h2>
      <p className="foot-note" style={{ margin: 0 }}>
        Cash may go below zero up to the limit, at {(credit.annualRate * 100).toFixed(0)}% interest a year on the overdrawn amount, charged daily. The limit is a {formatMoney(CREDIT_PARAMS.baseLimitUsd)} base line plus {Math.round(CREDIT_PARAMS.fleetAdvanceRate * 100)}% of the value of aircraft you own outright plus {CREDIT_PARAMS.revenueMonths} months of revenue.
      </p>
      <div className="credit-bar" role="img" aria-label={`${formatMoney(credit.drawnUsd)} of the ${formatMoney(credit.limitUsd)} credit line is drawn`}><span style={{ width: `${(used * 100).toFixed(1)}%` }} /></div>
      <dl className="credit-grid">
        <div><dt>Limit</dt><dd>{formatMoney(credit.limitUsd)}</dd></div>
        <div><dt>Drawn (overdrawn cash)</dt><dd className={credit.drawnUsd > 0 ? "neg" : ""}>{formatMoney(credit.drawnUsd)}</dd></div>
        <div><dt>Headroom</dt><dd className={credit.headroomUsd < 0 ? "neg" : ""}>{formatMoney(credit.headroomUsd)}</dd></div>
        <div><dt>Interest rate</dt><dd>{(credit.annualRate * 100).toFixed(1)}% a year</dd></div>
        <div><dt>Interest today</dt><dd>{formatMoney(credit.interestPerDayUsd)}</dd></div>
        <div><dt>Interest paid, total</dt><dd>{formatMoney(credit.interestPaidUsd)}</dd></div>
        <div><dt>Owed at delivery (open orders)</dt><dd>{formatMoney(credit.owedAtDeliveryUsd)}</dd></div>
        <div><dt>Cash after those balances</dt><dd className={credit.cashAfterBalancesUsd < 0 ? "neg" : ""}>{formatMoney(credit.cashAfterBalancesUsd)}</dd></div>
      </dl>
      {credit.distress ? (
        <p className="credit-status bad" role="status">Distress: cash {formatMoney(cash)} is beyond the limit. {credit.distress.daysLeft} days left before bankruptcy. Sell idle aircraft you own (Fleet), close routes or cancel pending orders to get back within the line.</p>
      ) : tone === "warn" ? (
        <p className="credit-status" role="status">More than three quarters of the credit line is drawn.</p>
      ) : null}
    </section>
  );
}

/** Fuel: today's quote and its trend, the company's weekly bill, the routes that burn it, and the +20% adverse case. */
function FuelPanel({ req, focus }: { req: number; focus: boolean }) {
  useSimSelector((s) => s.ledger); // re-render as days pass
  const sim = bridge.getSim?.();
  const fx = useMemo(() => (sim ? fuelExposure(sim) : null), [sim]);
  const shown = !!fx && fx.weeklyUsd > 0;
  // FinanceView marks each request answered whatever it shows, so one that finds no Fuel card cannot fire on a later visit.
  useEffect(() => {
    if (!focus || !shown) return;
    // After the panels above have laid out (two frames), so the card lands at the top and stays there.
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById("fin-fuel")?.scrollIntoView({ block: "start" })));
  }, [req]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!fx || fx.weeklyUsd <= 0) return null;
  const W = 300, H = 64, P = 4;
  const prices = fx.trend.map((t) => t.price);
  const lo = Math.min(...prices) * 0.97, hi = Math.max(...prices) * 1.03;
  const x = (i: number) => P + (i / Math.max(1, prices.length - 1)) * (W - 2 * P);
  const y = (v: number) => P + ((hi - v) / (hi - lo || 1)) * (H - 2 * P);
  const first = prices[0]!, now = fx.priceUsdPerGallon;
  const change = first > 0 ? now / first - 1 : 0;
  const top = fx.routes.slice(0, 5);
  const max = top[0]?.weeklyUsd ?? 1;
  const monthly = (w: number) => (w * 52) / 12;
  const pct = Math.round(ADVERSE_FUEL_SHOCK * 100);
  return (
    <section className="panel-box" aria-label="Fuel" id="fin-fuel">
      <h2>Fuel</h2>
      <div className="fuel-top">
        <figure className="fuel-spark">
          <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Jet fuel at your hub over 26 weeks: ${first.toFixed(2)} to ${now.toFixed(2)} dollars a gallon.`}>
            <polyline points={prices.map((p, i) => `${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(" ")} fill="none" className="cash-line" strokeWidth="2" strokeLinejoin="round" />
            <circle cx={x(prices.length - 1)} cy={y(now)} r="3.5" className="fuel-dot" />
          </svg>
          <figcaption><b>${now.toFixed(2)}</b>/gal today, <span className={change > 0.005 ? "neg" : change < -0.005 ? "pos" : ""}>{change >= 0 ? "+" : "−"}{Math.abs(change * 100).toFixed(0)}%</span> on 26 weeks ago</figcaption>
        </figure>
        <dl className="credit-grid fuel-cases">
          <div><dt>Fuel bill</dt><dd>{formatMoney(monthly(fx.weeklyUsd))}/mo</dd></div>
          <div><dt>Bill at fuel +{pct}%</dt><dd className="neg">{formatMoney(monthly(fx.weeklyUsd * (1 + ADVERSE_FUEL_SHOCK)))}/mo</dd></div>
          <div><dt>Share of route costs</dt><dd>{Math.round(fx.shareOfRouteCosts * 100)}%</dd></div>
          <div><dt>Profit change, fuel +{pct}%</dt><dd className="neg">{formatMoney(monthly(fx.adverseRouteProfitWeekly - fx.routeProfitWeekly), { sign: true })}/mo</dd></div>
        </dl>
      </div>
      <h3 className="fuel-h">Biggest fuel bills <span className="hint">(a week)</span></h3>
      <ul className="fuel-bars">
        {top.map((r) => (
          <li key={r.routeId}>
            <span className="name">{r.origin}–{r.destination}</span>
            <span className="bar" aria-hidden="true"><span style={{ width: `${((r.weeklyUsd / max) * 100).toFixed(1)}%` }} /></span>
            <span className="v">{formatMoney(r.weeklyUsd)}</span>
          </li>
        ))}
      </ul>
      <p className="foot-note">Today's price only: no one knows next month's. The +{pct}% case holds passengers, fares and every other cost.</p>
    </section>
  );
}

/** One step of the value bridge: a floating bar from the running total before it to the total after it. */
interface Step { label: string; from: number; to: number; total?: boolean; tip: string }

/** Steps of the bridge from last month's estimate to this month's. Every non-zero part is shown, so the lines always add up. */
export function bridgeSteps(prev: ValuationPoint, next: ValuationPoint, deal?: { name: string; cashUsd: number }): Step[] {
  const b = valuationBridge(prev, next);
  // A merger's one-time cash (price, the other airline's cash, transition) gets its own line instead of hiding inside Cash.
  const dealCash = deal && Math.abs(deal.cashUsd) >= 1000 ? deal.cashUsd : 0;
  const parts: [string, number, string, boolean][] = [
    [`Earnings ×${next.multiple}`, b.operationsUsd, `Change in a year's earnings, times ${next.multiple}`, true],
    [`Fuel price ×${next.multiple}`, b.fuelUsd, `Change in the fuel price effect, times ${next.multiple}`, false],
    ["Aircraft", b.fleetUsd, "Aircraft bought, sold, delivered or aged, and deposits paid", false],
    ["Fleet floor", b.recoveryUsd, "Change in the floor that values a losing airline at what its fleet would fetch", false],
    ...(dealCash !== 0 ? [[`Merger with ${deal!.name}`, dealCash, "One-time cash at closing: the price, the other airline's cash, and the name change", false] as [string, number, string, boolean]] : []),
    ["Cash", b.cashUsd - dealCash, dealCash !== 0 ? "Change in cash apart from the merger; an overdraft counts as debt" : "Change in cash; an overdraft counts as debt", true],
  ];
  const steps: Step[] = [{ label: formatMonthYear(prev.day - 1), from: 0, to: prev.equityUsd, total: true, tip: "Estimate a month ago" }];
  let run = prev.equityUsd;
  for (const [label, v, tip, always] of parts) {
    if (!always && Math.abs(v) < 1000) continue;
    steps.push({ label, from: run, to: run + v, tip });
    run += v;
  }
  steps.push({ label: formatMonthYear(next.day - 1), from: 0, to: next.equityUsd, total: true, tip: "Estimate now" });
  return steps;
}

/** One tile of the value formula: earnings x multiple + owned aircraft + cash = value. The tiles' amounts add up to the value exactly. */
export interface ValueTerm { op: string; label: string; usd: number; note?: string }

export function valueTerms(v: ValuationPoint): ValueTerm[] {
  const yearly = v.earningsUsd + v.fuelAdjustmentUsd;
  const ops = v.operatingValueUsd + v.recoveryTopUpUsd;
  const fuelNote = Math.abs(v.fuelAdjustmentUsd) >= 1000
    ? `${formatMoney(v.earningsUsd)} earned, ${formatMoney(v.fuelAdjustmentUsd, { sign: true })} as fuel ${v.fuelAdjustmentUsd < 0 ? "is dearer" : "is cheaper"} than its average`
    : undefined;
  return [
    { op: "", label: "A year's earnings", usd: yearly, ...(fuelNote ? { note: fuelNote } : {}) },
    { op: `×${v.multiple}`, label: "Operations", usd: ops, ...(v.recoveryTopUpUsd > 0 ? { note: "Raised to what the fleet would fetch" } : {}) },
    { op: "+", label: "Aircraft you own", usd: v.fleetValueUsd + v.depositsUsd, ...(v.depositsUsd > 0 ? { note: `incl. ${formatMoney(v.depositsUsd)} deposits` } : v.fleetValueUsd === 0 ? { note: "leased aircraft add nothing" } : {}) },
    v.cashUsd >= 0 ? { op: "+", label: "Cash at month end", usd: v.cashUsd } : { op: "−", label: "Overdraft (debt)", usd: -v.cashUsd },
    { op: "=", label: "Value", usd: v.equityUsd },
  ];
}

/** The first day of the month after `day`: when the next month-end estimate is made. */
function nextMonthStart(day: number): number {
  const c = dayToDate(day);
  return day - (c.dayOfMonth - 1) + daysInMonth(c.year, c.month);
}

/** Company value: estimated equity value, the formula that makes it, and a waterfall of what moved it since last month. */
function CompanyValuePanel() {
  const points = useSimSelector(() => bridge.getSim?.()?.valuations ?? null);
  const day = useSimSelector((s) => s.day);
  const pts = points ?? [];
  const now = pts.at(-1);
  if (!now) {
    return (
      <section className="panel-box" aria-label="Company value">
        <h2>Company value</h2>
        <p className="foot-note" style={{ margin: 0 }}>The first estimate comes on {formatDate(nextMonthStart(day))}, from your results so far. It is a year's earnings times {VALUATION_PARAMS.multiple}, plus the aircraft you own and your cash.</p>
      </section>
    );
  }
  const prev = pts.at(-2);
  const change = prev ? now.equityUsd - prev.equityUsd : null;
  // Estimates are made at month end, so one taken before a merger closed leaves out what the merger added.
  const integ = bridge.getSim?.()?.deals?.integration;
  const merged = integ && integ.day >= now.day ? integ : null;
  const early = now.windowDays < VALUATION_PARAMS.minDays;

  // A merger that closed inside this month moved cash, aircraft and earnings at once; say so above the bridge. Estimates are taken
  // before a closing on the same day, so one dated prev.day is in this change and one dated now.day is not yet (see `merged`).
  const mergedIn = prev ? (bridge.getSim?.()?.deals?.log ?? []).find((r) => r.status === "closed" && r.endDay >= prev.day && r.endDay < now.day) : undefined;
  const steps = prev ? bridgeSteps(prev, now, mergedIn?.cashUsd !== undefined ? { name: mergedIn.rivalName, cashUsd: mergedIn.cashUsd } : undefined) : [];
  const ends = steps.flatMap((st) => [st.from, st.to]);
  const lo = Math.min(0, ...ends), hi = Math.max(0, ...ends);
  const pos = (v: number) => ((v - lo) / (hi - lo || 1)) * 100;
  return (
    <section className="panel-box" aria-label="Company value">
      <h2>Company value</h2>
      <div className="value-hero">
        <span className="hint">Estimated value, {formatMonthYear(now.day - 1)}</span>
        <b data-testid="value-headline"><Flap className="lg" text={formatMoney(now.equityUsd)} /></b>
        {change !== null && <span className={change >= 0 ? "pos" : "neg"}>{formatMoney(change, { sign: true })} on last month</span>}
        {early && <span className="hint">Early estimate: {now.windowDays} days of results, scaled to a year</span>}
        {merged && <span className="hint" data-testid="value-premerger">Before the merger with {merged.rivalName} on {formatDate(merged.day)}. The estimate on {formatDate(nextMonthStart(day))} includes it.</span>}
      </div>
      <ol className="value-formula" aria-label="How the value is worked out">
        {valueTerms(now).map((t) => (
          <li key={t.label} className={t.op === "=" ? "total" : ""} title={t.note}>
            {t.op && <span className="op" aria-hidden="true">{t.op}</span>}
            <span className="tile"><span className="lbl">{t.label}</span><b className={t.usd < 0 ? "neg" : ""}>{formatMoney(t.usd)}</b>{t.note && <small>{t.note}</small>}</span>
          </li>
        ))}
      </ol>
      {steps.length > 0 && (
        <>
          <h3 className="fuel-h">What moved it since last month</h3>
          {mergedIn && <p className="hint value-merger" data-testid="value-merger">Includes the merger with {mergedIn.rivalName} on {formatDate(mergedIn.endDay)}{mergedIn.cashUsd !== undefined ? ": its closing cash has its own line; its aircraft and earnings are inside the others." : ": its cash, aircraft and earnings are inside each line."}</p>}
          <ul className="value-bridge" aria-label="Change in value since last month">
            {steps.map((st) => {
              const a = Math.min(st.from, st.to), b = Math.max(st.from, st.to);
              const d = st.to - st.from;
              const kind = st.total ? "total" : d >= 0 ? "up" : "down";
              return (
                <li key={st.label} title={`${st.tip}: ${st.total ? formatMoney(st.to) : formatMoney(d, { sign: true })}`}>
                  <span className="name">{st.label}</span>
                  <span className="track" aria-hidden="true"><span className={kind} style={{ left: `${pos(a).toFixed(2)}%`, width: `${Math.max(0.6, pos(b) - pos(a)).toFixed(2)}%` }} /></span>
                  <span className={`v ${st.total ? "" : d >= 0 ? "pos" : "neg"}`}>{st.total ? formatMoney(st.to) : formatMoney(d, { sign: true })}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p className="foot-note">Earnings are your last {Math.min(now.windowDays, 365)} days of profit, scaled to a year, with owned aircraft charged as if leased so they are not counted twice. For reference, book equity (cash, aircraft at cost less depreciation, deposits) is {formatMoney(now.bookEquityUsd)}.</p>
    </section>
  );
}

/** Fleet commonality: how many aircraft types are in service, how many are free, and what the extra ones cost each month. */
function DiversityPanel() {
  const d = useSimSelector((s) => s.diversity);
  if (!d) return null;
  return (
    <section className="panel-box" aria-label="Fleet types">
      <h2>Fleet types</h2>
      <p className="foot-note" style={{ margin: 0 }}>
        Every aircraft type beyond the first {d.freeTypes} adds crew training, spares and operations overhead: {formatMoney(DIVERSITY_PARAMS.perExtraTypeMonthlyUsd)} a month plus {formatMoney(DIVERSITY_PARAMS.perExtraTypePerAircraftMonthlyUsd)} for each aircraft in the fleet.
        Sell or return the last aircraft of a type to stop paying for it.
      </p>
      <dl className="credit-grid">
        <div><dt>Types in service</dt><dd>{d.types} ({d.freeTypes} free)</dd></div>
        <div><dt>Extra types</dt><dd className={d.extraTypes > 0 ? "neg" : ""}>{d.extraTypes}</dd></div>
        <div><dt>Aircraft</dt><dd>{d.fleetSize}</dd></div>
        <div><dt>Type overhead</dt><dd className={d.monthlyUsd > 0 ? "neg" : ""}>{formatMoney(d.monthlyUsd)} a month</dd></div>
      </dl>
    </section>
  );
}

/** Deposits and lease down payments paid on aircraft orders (sim cash log), by month, newest first. They are cash out but not a P&L cost. */
function DepositsPanel() {
  useSimSelector((s) => s.ledger); // re-render as days pass
  const log = (bridge.getSim?.()?.world.cashLog ?? []).filter((e) => /deposit|down payment/i.test(e.text));
  if (log.length === 0) return null;
  const byMonth = new Map<string, number>();
  for (const e of log) {
    const d = dayToDate(e.day);
    const k = `${d.year}-${String(d.month + 1).padStart(2, "0")}`;
    byMonth.set(k, (byMonth.get(k) ?? 0) + -e.amountUsd);
  }
  const total = log.reduce((s, e) => s - e.amountUsd, 0);
  const recent = [...log].reverse().slice(0, 8);
  return (
    <section className="panel-box" aria-label="Aircraft deposits">
      <h2>Aircraft deposits</h2>
      <p className="foot-note" style={{ margin: 0 }}>
        Deposits on purchases and lease down payments are paid in cash when you order. They are not in the monthly P&amp;L below (a purchase deposit becomes part of the aircraft's price, a lease down payment is not refunded), but they reduce cash. Total paid: {formatMoney(total)}.
      </p>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th scope="col">Month</th><th scope="col" className="num">Deposits paid</th></tr></thead>
          <tbody>{[...byMonth].reverse().slice(0, 12).map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td className="num neg">{formatMoney(-v)}</td></tr>)}</tbody>
        </table>
      </div>
      <ul className="foot-note">{recent.map((e, i) => <li key={i}>{formatDate(e.day)}: {e.text} ({formatMoney(e.amountUsd)})</li>)}</ul>
    </section>
  );
}

export default function FinanceView() {
  // Read before the empty state can return early (day 0), and answered in an effect (after FuelPanel's), so a link followed then
  // leaves nothing pending (review D #8), and one followed while Finance is already open still scrolls (review G).
  const fuelReq = useSyncExternalStore(subscribeFuelFocus, fuelFocusSeq);
  const fuelFocus = fuelFocusPending(fuelReq);
  useEffect(() => markFuelFocusHandled(fuelReq), [fuelReq]);
  const ledger = useSimSelector((s) => s.ledger);
  const cash = useSimSelector((s) => s.cash);
  const months = useMemo(() => monthly(ledger), [ledger]);
  // Maintenance is suspended (sim MAINTENANCE_ENABLED): hide its column unless an older save has maintenance costs in it.
  // Interest only appears once there has been some.
  const cols = useMemo(() => COLS.filter(([c]) => (c !== "Maintenance" || maintenanceEnabled() || months.some((m) => m.by.maintenance !== 0)) && (c !== "Interest" || months.some((m) => m.by.interest !== 0)) && (c !== "Fleet types" || months.some((m) => m.by.diversity !== 0)) && (c !== "Service & loyalty" || months.some((m) => m.by.service !== 0)) && (c !== "Card & Wi-Fi" || months.some((m) => m.income !== 0))), [months]);
  if (ledger.length === 0) {
    return (
      <div className="page">
        <header className="page-head"><h1>Finance</h1><p>Monthly results from the simulation.</p></header>
        <div className="empty-state"><h2>No results yet</h2><p>Start the clock. Revenue, costs and profit appear here as days are simulated.</p></div>
      </div>
    );
  }
  const year = dayToDate(ledger[ledger.length - 1]!.day).year;
  const ytd = months.filter((m) => m.year === year).reduce((a, m) => ({ revenue: a.revenue + m.revenue, profit: a.profit + m.profit }), { revenue: 0, profit: 0 });
  const rows = [...months].reverse();
  return (
    <div className="page">
      <header className="page-head"><h1>Finance</h1><p>{year} year to date. Results are summed from the daily simulation; the current month is partial.</p></header>
      <section className="fin-stats" aria-label="Summary">
        <div className="fin-stat"><span className="k">Cash</span><span className="v">{formatMoney(cash)}</span></div>
        <div className="fin-stat"><span className="k">Revenue, {year}</span><span className="v">{formatMoney(ytd.revenue)}</span></div>
        <div className="fin-stat"><span className="k">Profit, {year}</span><span className={`v ${ytd.profit >= 0 ? "pos" : "neg"}`}>{formatMoney(ytd.profit, { sign: true })}</span></div>
        <div className="fin-stat"><span className="k">Margin</span><span className={`v ${ytd.profit >= 0 ? "pos" : "neg"}`}>{ytd.revenue > 0 ? `${((ytd.profit / ytd.revenue) * 100).toFixed(1)}%` : "n/a"}</span></div>
      </section>
      <CreditPanel />
      <CompanyValuePanel />
      <FuelPanel req={fuelReq} focus={fuelFocus} />
      <DiversityPanel />
      <DepositsPanel />
      <section className="panel-box" aria-label="Profit by month"><h2>Profit by month</h2><ProfitChart months={months} /></section>
      {ledger.length > 1 && <section className="panel-box" aria-label="Cash balance"><h2>Cash balance</h2><CashChart ledger={ledger} /></section>}
      <section className="panel-box" aria-label="Monthly profit and loss">
        <h2>Monthly P&amp;L</h2>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th scope="col">Month</th>{cols.map(([c]) => <th key={c} scope="col" className="num">{c}</th>)}</tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.index}>
                  <th scope="row">{m.label}{m.days < daysIn(m) ? <span className="hint"> so far</span> : null}</th>
                  {cols.map(([c, f]) => { const v = f(m); return <td key={c} className={`num ${c === "Profit" ? (v < 0 ? "neg" : "pos") : ""}`}>{formatMoney(v)}</td>; })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="foot-note">Fleet and corporate costs are aircraft lease, overhead{maintenanceEnabled() ? " and maintenance checks" : ""}. Route costs are summed from each route's weekly ledger divided by seven.{months.some((m) => m.income !== 0 || m.by.service !== 0) ? " Card & Wi-Fi is the banks' payments per cardholder and Wi-Fi sales; card signing payments go straight to cash and are not revenue (Service & loyalty shows them)." : ""}</p>
      </section>
    </div>
  );
}

const daysIn = (m: MonthRecord) => new Date(Date.UTC(m.year, m.month + 1, 0)).getUTCDate();
