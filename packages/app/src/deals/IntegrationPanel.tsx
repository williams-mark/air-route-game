import { Fragment, useEffect, useState } from "react";
import { disposalQuote, fleetHoursByTypeBase, playerReserveUsd, routeHoursPerTrip, routesFlownBy, stepDay, type SimState } from "@arg/sim";
import { formatDate, formatMoney } from "../sim/format";
import { Signage } from "../ui/Signage";
import { bridge, togglePause, useSimSelector } from "../sim/useSim";
import { useUi } from "../store";
import { useToasts } from "../routes/store";
import { Modal } from "../shell/Modal";
import { livePreview, operatingMix } from "../routes/helpers";
import { shortTypeLabel } from "../aircraft/names";
import { cashOutlook, integrationFinished, integrationReview, integrationView, payments30, reserveChart, REVIEW_DAYS, type CashOutlook, type IntegrationView } from "./helpers";

/** Days the checklist runs the sim forward: 13 weeks for the reserve chart, the first 30 for the cash line. */
const FORECAST_DAYS = 91;
let forecastCache: { key: string; path: { day: number; cashUsd: number }[]; reserveUsd: number } | null = null;

/**
 * Everything the forward run reads that a player can change: the whole world (routes, fleet, fare policies, terminals, service
 * levels, hubs) less its cash log, plus aircraft meta, planner, amenities, orders, credit, outstations and the integration's deal and floors (not its checklist ticks, which change nothing ahead).
 * Memoised per state, since the panel re-renders often and the state object only changes when something does.
 */
const keyMemo = new WeakMap<SimState, string>();
function forecastKey(sim: SimState): string {
  let k = keyMemo.get(sim);
  if (k === undefined) {
    const { cashLog: _log, cash, ...world } = sim.world;
    k = JSON.stringify([Math.round(cash), world, sim.fleetMeta, sim.planner ?? null, sim.amenities ?? null, sim.orders,
      sim.credit ?? null, sim.outstations ?? null, sim.deals?.integration?.dealId ?? null, sim.deals?.integration?.floors ?? null]);
    keyMemo.set(sim, k);
  }
  return k;
}

export interface CashForecast { outlook: CashOutlook; reserveUsd: number }

/**
 * Cash over the next 13 weeks if nothing changes, from the full sim run forward on a copy (#47, #50). It takes about a second, so
 * it runs about 30 ms at a time between frames (the page stays responsive) and again only when something it depends on changes. The
 * reserve is the one the airline will need at its combined costs: measured on the run's last 30 days, not today's, which still
 * average mostly pre-merger days (review D #15).
 */
function useCashForecast(sim: SimState | null): CashForecast | null | "pending" {
  const key = sim ? forecastKey(sim) : "";
  const [res, setRes] = useState(forecastCache?.key === key ? forecastCache : null);
  useEffect(() => {
    if (!sim) return;
    if (forecastCache?.key === key) { setRes(forecastCache); return; }
    setRes(null);
    let s = sim;
    const path: { day: number; cashUsd: number }[] = [];
    let t: ReturnType<typeof setTimeout>;
    const chunk = () => {
      const t0 = performance.now();
      do { s = stepDay(s); path.push({ day: s.world.day, cashUsd: s.world.cash }); } while (path.length < FORECAST_DAYS && performance.now() - t0 < 30);
      if (path.length < FORECAST_DAYS) { t = setTimeout(chunk, 0); return; }
      forecastCache = { key, path, reserveUsd: playerReserveUsd(s) };
      setRes(forecastCache);
    };
    t = setTimeout(chunk, 40);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!sim) return null;
  if (!res) return "pending";
  const outlook = cashOutlook(res.path, res.reserveUsd);
  return outlook ? { outlook, reserveUsd: res.reserveUsd } : null;
}

function ReserveChart({ o, reserveUsd }: { o: CashOutlook; reserveUsd: number }) {
  const w = 220, h = 44;
  const c = reserveChart(o.weekly, reserveUsd, w, h);
  return (
    <svg className="integ-reserve-chart" width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Cash at the end of each of the next ${o.weekly.length} weeks against the reserve; ${o.weeksBelow} below it`}>
      <line className="reserve" x1={0} x2={w} y1={c.reserveY} y2={c.reserveY} />
      <polyline className="cash" points={c.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")} />
      {c.points.map((p, i) => <circle key={i} className={p.tone} cx={p.x} cy={p.y} r={2.4} />)}
    </svg>
  );
}
import "./deals.css";

/** The paused checklist after a deal closes. Each section can be ticked off; Resume clock is always there. */
export function IntegrationPanel() {
  const open = useUi((s) => s.dealPanel === "integration");
  const setPanel = useUi((s) => s.setDealPanel);
  // Re-render on any change to the integration, the routes or the fleet.
  useSimSelector(() => bridge.getSim?.()?.deals?.integration ?? null);
  useSimSelector((s) => s.routes);
  useSimSelector((s) => s.fleet);
  useSimSelector((s) => s.cash);
  const sim = bridge.getSim?.() ?? null;
  const v = sim ? integrationView(sim) : null;
  if (!open || !v) return null;
  return <IntegrationBody v={v} onClose={() => setPanel(null)} />;
}

function Done({ item, v, label }: { item: string; v: IntegrationView; label: string }) {
  const on = v.done.has(item);
  return (
    <label className="integ-done">
      <input type="checkbox" checked={on} onChange={(e) => bridge.dispatch({ kind: "setIntegrationItem", item, done: e.target.checked })} data-testid={`integ-done-${item}`} />
      {label}
    </label>
  );
}

function IntegrationBody({ v, onClose }: { v: IntegrationView; onClose: () => void }) {
  const push = useToasts((s) => s.push);
  const paused = useSimSelector((s) => s.speed === 0);
  const setView = useUi((s) => s.setView);
  const select = useUi((s) => s.select);
  const [freq, setFreq] = useState<Record<string, string>>({});
  // The result of the last Apply per row, shown in the row: a toast sits behind this modal, so a refusal looked like success.
  const [rowMsg, setRowMsg] = useState<Record<string, { ok: boolean; text: string }>>({});
  const finished = integrationFinished(v);

  const apply = (routeId: string, value: string) => {
    const n = Math.round(Number(value));
    const r = bridge.dispatch({ kind: "updateRoute", id: routeId, patch: { weeklyFrequency: n } });
    if (r && !r.ok) {
      setRowMsg((m) => ({ ...m, [routeId]: { ok: false, text: r.error.message } }));
      push("alert", r.error.message);
      return;
    }
    // Stored: drop the draft so the box shows the schedule the sim now holds.
    setFreq((f) => { const { [routeId]: _done, ...rest } = f; return rest; });
    setRowMsg((m) => ({ ...m, [routeId]: { ok: true, text: `Scheduled ${n}/wk from tomorrow.` } }));
    push("good", `Schedule set to ${n}/wk.`);
  };
  const returnOne = (ids: string[]) => {
    const sim = bridge.getSim?.();
    if (!sim) return;
    const idle = ids.find((id) => routesFlownBy(sim, id).length === 0);
    if (!idle) return;
    const q = disposalQuote(sim, idle, "return");
    const tail = sim.world.fleet.find((a) => a.id === idle)?.tailNumber ?? idle;
    const r = bridge.dispatch({ kind: "returnLease", aircraftId: idle });
    if (r && !r.ok) push("alert", r.error.message);
    else push("good", `${tail} returned to its lessor${q.ok ? ` for a ${formatMoney(q.feeUsd)} fee` : ""}.`);
  };
  // Weekly profit change of a typed frequency, on the same live model as the route inspector (this route plus the effect on others).
  const change = (routeId: string, value: string): number | null => {
    const sim = bridge.getSim?.();
    const n = Math.round(Number(value));
    if (!sim || !(n >= 1)) return null;
    const p = livePreview(sim, routeId, { weeklyFrequency: n });
    return p ? p.delta.profit + p.otherRoutesDelta : null;
  };
  // One draft across all the rows: every typed frequency, applied together.
  const drafts = v.duplicates.filter((d) => freq[d.routeId] !== undefined && Math.round(Number(freq[d.routeId])) !== d.frequency && Number(freq[d.routeId]) >= 1);
  const applyAll = () => { for (const d of drafts) apply(d.routeId, freq[d.routeId]!); };
  const resume = () => { onClose(); if (paused) togglePause(); };
  const showRoute = (id: string) => { onClose(); setView("routes"); select({ kind: "route", id }); };
  const sim = bridge.getSim?.() ?? null;
  const forecast = useCashForecast(sim);
  const outlook = forecast && forecast !== "pending" ? forecast.outlook : forecast;
  const aheadReserve = forecast && forecast !== "pending" ? forecast.reserveUsd : v.reserveUsd;
  // Today's reserve averages the last 30 days of costs; right after closing most of them are from before the merger.
  const closedDay = sim?.deals?.integration?.day;
  const preMergerDays = sim && closedDay !== undefined ? sim.snapshots.slice(-30).filter((x) => x.day < closedDay).length : 0;
  const showAhead = aheadReserve > v.reserveUsd * 1.05;
  const pay = sim ? payments30(sim, v.leaseMonthlyUsd) : { balancesUsd: 0, deliveries: 0, leaseUsd: v.leaseMonthlyUsd };
  const hours = sim ? fleetHoursByTypeBase(sim) : [];
  const review = sim ? integrationReview(sim) : null;

  return (
    <Modal label={`Integrating ${v.rivalName}`} className="dialog deal-review integ" initialFocus="h1" onClose={onClose}>
      <header className="deal-head">
        <Signage className="deal-kicker" code="M&A" label={`Closed ${formatDate(v.day)}`} status={finished ? "Checklist done" : "Clock paused"} tone={finished ? "go" : "hold"} />
        <h1 tabIndex={-1}>Integrating {v.rivalName}</h1>
      </header>

      <dl className="deal-figs">
        <div><dt>Cash today</dt><dd className={v.cashUsd < v.reserveUsd ? "neg" : ""}>{formatMoney(v.cashUsd)}</dd></div>
        <div title="Three months of costs at the last 30 days' average, or the minimum reserve if higher"><dt>Reserve today</dt><dd>{formatMoney(v.reserveUsd)}</dd></div>
        <div><dt>Inherited leases</dt><dd>{formatMoney(v.leaseMonthlyUsd)}/mo</dd></div>
        <div title="If you change nothing: the whole game run forward 30 days, rivals, deliveries, leases and checks included"><dt>Cash in 30 days</dt><dd className={outlook && outlook !== "pending" && outlook.cash30Usd < aheadReserve ? "neg" : ""} data-testid="integ-cash30">{outlook === "pending" ? "…" : outlook ? formatMoney(outlook.cash30Usd) : "–"}</dd></div>
      </dl>
      <p className="hint integ-outlook" data-testid="integ-outlook">
        Due in the next 30 days: {pay.deliveries > 0 ? `${formatMoney(pay.balancesUsd)} in delivery balances (${pay.deliveries} aircraft)` : "no delivery balances"} and {formatMoney(pay.leaseUsd)} of inherited leases.
        {outlook && outlook !== "pending" && outlook.lowUsd < v.cashUsd && ` If nothing changes, cash dips to ${formatMoney(outlook.lowUsd)} on ${formatDate(outlook.lowDay)}.`}
      </p>

      {review && (
        <section className="deal-sec integ-review" data-testid="integ-review">
          <h2>First {REVIEW_DAYS} days</h2>
          <ul className="integ-list">
            <li>Inherited routes flew {review.inherited.flown} of {review.inherited.planned} planned round trips last week ({review.inherited.routes} routes).</li>
            <li>Profit since closing {formatMoney(review.profitUsd, { sign: true })}; cash {formatMoney(review.cashUsd)}, {review.cashUsd >= review.reserveUsd ? `${formatMoney(review.cashUsd - review.reserveUsd)} above` : `${formatMoney(review.reserveUsd - review.cashUsd)} below`} the reserve.</li>
            <li>{review.commitments.total === 0 ? "No commitments to keep." : `${review.commitments.met} of ${review.commitments.total} commitments met.`}{review.nameUsd !== null && review.nameUsd > 0 ? ` The name change cost ${formatMoney(review.nameUsd)} at closing.` : ""}</li>
          </ul>
          <Done item="review" v={v} label="Review read" />
        </section>
      )}

      <section className="deal-sec">
        <h2>Schedules <span className="chip">{v.duplicates.length + v.trimmed.length}</span></h2>
        {v.duplicates.length === 0 ? <p className="hint">No route was flown by both airlines.</p> : (
          <table className="integ-table">
            <thead><tr><th scope="col">Flown by both</th><th scope="col" className="num">Yours</th><th scope="col" className="num">Theirs</th><th scope="col" className="num">Now /wk</th><th scope="col" className="num" title="Weekly profit change, this route and the ones it competes with, if you apply the frequency you type">Change /wk</th><th scope="col"><span className="sr-only">Set</span></th></tr></thead>
            <tbody>
              {v.duplicates.map((d) => {
                const val = freq[d.routeId] ?? String(d.frequency);
                const typed = Number(val) !== d.frequency;
                const delta = typed ? change(d.routeId, val) : null;
                const msg = rowMsg[d.routeId];
                const per = sim ? routeHoursPerTrip(sim, d.routeId) : null;
                const mix = sim ? operatingMix(sim.routeReports[d.routeId]?.scheduling ?? null, sim.world.fleet) : [];
                const hoursDelta = typed && per !== null && Number(val) >= 1 ? (d.frequency - Math.round(Number(val))) * per : null;
                return (
                  <Fragment key={d.routeId}>
                  <tr>
                    <th scope="row"><button type="button" className="link-btn" onClick={() => showRoute(d.routeId)}>{d.origin}-{d.destination}</button>
                      {(mix.length > 0 || per !== null) && <span className="integ-sub" data-testid={`integ-ops-${d.routeId}`}>{mix.map((m) => `${shortTypeLabel(m.typeId)} ×${m.aircraft}`).join(", ")}{per !== null ? ` · ${per.toFixed(1)} h a round trip` : ""}</span>}</th>
                    <td className="num">{d.playerFrequency}</td>
                    <td className="num">{d.rivalFrequency}</td>
                    <td className="num"><input type="number" min={d.floor ?? 1} step={1} value={val} aria-label={`${d.origin}-${d.destination} weekly frequency`} onChange={(e) => setFreq((f) => ({ ...f, [d.routeId]: e.target.value }))} /></td>
                    <td className={`num ${delta === null ? "" : delta >= 0 ? "pos" : "neg"}`} data-testid={`integ-delta-${d.routeId}`} title="Change in weekly profit at the typed frequency, this route and the effect on your others">{delta === null ? "–" : formatMoney(delta, { sign: true })}
                      {hoursDelta !== null && Math.abs(hoursDelta) >= 0.05 && <span className="integ-sub" data-testid={`integ-hours-${d.routeId}`}>{hoursDelta > 0 ? "frees" : "needs"} {Math.abs(hoursDelta).toFixed(0)} h/wk</span>}</td>
                    <td><button type="button" disabled={!typed || !(Number(val) >= 1)} onClick={() => apply(d.routeId, val)}>Apply</button></td>
                  </tr>
                  {msg && <tr className="integ-msg"><td colSpan={6} className={msg.ok ? "pos" : "neg"} role={msg.ok ? "status" : "alert"} data-testid={`integ-msg-${d.routeId}`}>{msg.text}</td></tr>}
                  </Fragment>
                );
              })}
            </tbody>
            {drafts.length > 1 && (() => {
              const dFreq = drafts.reduce((n, d) => n + Math.round(Number(freq[d.routeId])) - d.frequency, 0);
              const dProfit = drafts.reduce((n, d) => n + (change(d.routeId, freq[d.routeId]!) ?? 0), 0);
              return (
                <tfoot><tr>
                  <th scope="row" colSpan={3}>{drafts.length} changes</th>
                  <td className="num">{dFreq > 0 ? "+" : ""}{dFreq}/wk</td>
                  <td className={`num ${dProfit >= 0 ? "pos" : "neg"}`} title="Each row's change added up; rows that share passengers can overlap" data-testid="integ-delta-all">{formatMoney(dProfit, { sign: true })}</td>
                  <td><button type="button" className="primary" onClick={applyAll} data-testid="integ-apply-all">Apply all</button></td>
                </tr></tfoot>
              );
            })()}
          </table>
        )}
        {v.trimmed.length > 0 && (
          <div className="integ-trim">
            <p className="hint">{v.rivalName} flew its aircraft harder than your maintenance plan allows, so these were cut at closing to fit:</p>
            <ul className="chips">
              {v.trimmed.map((t) => <li key={t.routeId}><button type="button" className="chip link-btn" onClick={() => showRoute(t.routeId)} data-testid={`integ-trim-${t.routeId}`}>{t.origin}-{t.destination} {t.from}→{t.to}/wk{t.now !== t.to ? ` · now ${t.now}` : ""}</button></li>)}
            </ul>
          </div>
        )}
        <Done item="duplicates" v={v} label="Schedules reviewed" />
      </section>

      <section className="deal-sec">
        <h2>Commitments <span className="chip">{v.commitments.length}</span></h2>
        {v.commitments.length === 0 ? <p className="hint">The deal carries no route commitment.</p> : (
          <ul className="integ-list">
            {v.commitments.map((c) => (
              <li key={c.routeId} className={c.met ? "ok" : "bad"}>
                <strong>{c.origin}-{c.destination}</strong> at least {c.min}/wk until {formatDate(c.untilDay)} · now {c.frequency}/wk {c.met ? "✓" : "below"}
                {c.weeklyProfitUsd !== null && <span className={`integ-cost ${c.weeklyProfitUsd < 0 ? "neg" : "pos"}`} data-testid={`integ-commit-${c.routeId}`}> · {c.weeklyProfitUsd < 0 ? `loses ${formatMoney(-c.weeklyProfitUsd)}/wk while you keep it` : `earns ${formatMoney(c.weeklyProfitUsd)}/wk`}</span>}
              </li>
            ))}
          </ul>
        )}
        <Done item="commitments" v={v} label="Commitments noted" />
      </section>

      <section className="deal-sec">
        <h2>Inherited leases <span className="chip">{v.leases.reduce((n, l) => n + l.count, 0)}</span></h2>
        {v.leases.length === 0 ? <p className="hint">No inherited aircraft in service.</p> : (
          <table className="integ-table">
            <thead><tr><th scope="col">Type</th><th scope="col" className="num">Aircraft</th><th scope="col" className="num">Idle</th><th scope="col" className="num">/mo</th><th scope="col"><span className="sr-only">Return</span></th></tr></thead>
            <tbody>
              {v.leases.map((l) => {
                const idle = sim ? l.ids.filter((id) => routesFlownBy(sim, id).length === 0) : [];
                const q = sim && idle[0] ? disposalQuote(sim, idle[0], "return") : null;
                const fee = q && q.ok ? q.feeUsd : null;
                const name = sim?.aircraftTypes.find((t) => t.id === l.typeId)?.name ?? l.typeId;
                return (
                  <tr key={l.typeId}>
                    <th scope="row">{name}</th>
                    <td className="num">{l.count}</td>
                    <td className="num">{idle.length}</td>
                    <td className="num">{formatMoney(l.monthlyUsd)}</td>
                    <td>{idle.length === 0 ? <span className="hint">All flying</span> : fee !== null ? <button type="button" onClick={() => returnOne(l.ids)}>Return 1 idle · {formatMoney(fee)} fee</button> : <span className="hint">{q && !q.ok ? q.message : "Cannot return now"}</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {hours.length > 0 && (
          <>
            <h3 className="integ-h3">Block hours this week</h3>
            <table className="integ-table integ-hours" data-testid="integ-hours-table">
              <thead><tr><th scope="col">Type</th><th scope="col">Base</th><th scope="col" className="num">Aircraft</th><th scope="col">Used of available</th></tr></thead>
              <tbody>
                {hours.slice(0, 8).map((h) => {
                  const share = h.availableHours > 0 ? h.usedHours / h.availableHours : 0;
                  return (
                    <tr key={`${h.typeId}|${h.base}`}>
                      <th scope="row">{shortTypeLabel(h.typeId)}</th>
                      <td>{h.base}</td>
                      <td className="num">{h.aircraft}</td>
                      <td><span className="integ-gauge" aria-hidden="true"><span className={share > 0.97 ? "full" : share < 0.6 ? "slack" : ""} style={{ width: `${Math.min(100, share * 100).toFixed(0)}%` }} /></span> {Math.round(h.usedHours)} of {Math.round(h.availableHours)} h/wk</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {hours.length > 8 && <p className="hint">Busiest 8 of {hours.length} type and base pairs.</p>}
          </>
        )}
        <Done item="leases" v={v} label="Fleet reviewed" />
      </section>

      <section className="deal-sec">
        <h2>Cash</h2>
        <p className="hint">{v.cashUsd >= v.reserveUsd ? `${formatMoney(v.cashUsd - v.reserveUsd)} above today's reserve${showAhead ? `; ${v.cashUsd >= aheadReserve ? `${formatMoney(v.cashUsd - aheadReserve)} above` : `${formatMoney(aheadReserve - v.cashUsd)} below`} the ${formatMoney(aheadReserve)} the combined airline will need` : ""}.` : `${formatMoney(v.reserveUsd - v.cashUsd)} below the reserve: cut idle capacity or slow orders.`}</p>
        {v.cashMoved && Math.abs(v.cashMoved.closingUsd - v.cashMoved.previewUsd) >= 1000 && (
          <p className="hint" data-testid="integ-cash-moved">Previewed {formatMoney(v.cashMoved.previewUsd)} at signing, {formatMoney(v.cashMoved.closingUsd)} at closing: your cash {formatMoney(v.cashMoved.yoursUsd, { sign: true })} and {v.rivalName}'s {formatMoney(v.cashMoved.theirsUsd, { sign: true })} while both kept flying{Math.abs(v.cashMoved.nameUsd) >= 1000 ? `, the name change ${formatMoney(v.cashMoved.nameUsd, { sign: true })}` : ""}.</p>
        )}
        {outlook && outlook !== "pending" && (
          <div className="integ-reserve" data-testid="integ-reserve">
            <ReserveChart o={outlook} reserveUsd={aheadReserve} />
            <p className="hint">{outlook.weeksBelow === 0 ? `Above the reserve at every week-end for ${outlook.weekly.length} weeks if nothing changes.` : `${outlook.weeksBelow} of the next ${outlook.weekly.length} week-ends below the reserve if nothing changes.`}
              {showAhead && ` The line is the ${formatMoney(aheadReserve)} reserve the combined airline will need, from its costs in the run's last 30 days${preMergerDays > 0 ? `; today's ${formatMoney(v.reserveUsd)} still counts ${preMergerDays} of 30 days from before the merger` : ""}.`}</p>
          </div>
        )}
        {outlook === "pending" && <p className="hint">Running the next 13 weeks forward…</p>}
        <Done item="cash" v={v} label="Cash checked" />
      </section>

      <footer className="deal-actions">
        <button type="button" onClick={onClose}>Close</button>
        <button type="button" className="primary" onClick={resume} data-testid="integ-resume">{paused ? "Resume clock" : "Back to the game"}</button>
      </footer>
    </Modal>
  );
}
