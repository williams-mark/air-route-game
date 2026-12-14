import { Fragment, useState } from "react";
import { disposalQuote, routesFlownBy } from "@arg/sim";
import { formatDate, formatMoney } from "../sim/format";
import { Signage } from "../ui/Signage";
import { bridge, togglePause, useSimSelector } from "../sim/useSim";
import { useUi } from "../store";
import { useToasts } from "../routes/store";
import { Modal } from "../shell/Modal";
import { livePreview } from "../routes/helpers";
import { integrationFinished, integrationView, type IntegrationView } from "./helpers";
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

  return (
    <Modal label={`Integrating ${v.rivalName}`} className="dialog deal-review integ" initialFocus="h1" onClose={onClose}>
      <header className="deal-head">
        <Signage className="deal-kicker" code="M&A" label={`Closed ${formatDate(v.day)}`} status={finished ? "Checklist done" : "Clock paused"} tone={finished ? "go" : "hold"} />
        <h1 tabIndex={-1}>Integrating {v.rivalName}</h1>
      </header>

      <dl className="deal-figs">
        <div><dt>Cash today</dt><dd className={v.cashUsd < v.reserveUsd ? "neg" : ""}>{formatMoney(v.cashUsd)}</dd></div>
        <div><dt>Reserve</dt><dd>{formatMoney(v.reserveUsd)}</dd></div>
        <div><dt>Inherited leases</dt><dd>{formatMoney(v.leaseMonthlyUsd)}/mo</dd></div>
      </dl>

      <section className="deal-sec">
        <h2>Schedules <span className="chip">{v.duplicates.length + v.trimmed.length}</span></h2>
        {v.duplicates.length === 0 ? <p className="hint">No route was flown by both airlines.</p> : (
          <table className="integ-table">
            <thead><tr><th scope="col">Flown by both</th><th scope="col" className="num">Yours</th><th scope="col" className="num">Theirs</th><th scope="col" className="num">Now /wk</th><th scope="col" className="num">Profit /wk</th><th scope="col"><span className="sr-only">Set</span></th></tr></thead>
            <tbody>
              {v.duplicates.map((d) => {
                const val = freq[d.routeId] ?? String(d.frequency);
                const typed = Number(val) !== d.frequency;
                const delta = typed ? change(d.routeId, val) : null;
                const msg = rowMsg[d.routeId];
                return (
                  <Fragment key={d.routeId}>
                  <tr>
                    <th scope="row"><button type="button" className="link-btn" onClick={() => showRoute(d.routeId)}>{d.origin}-{d.destination}</button></th>
                    <td className="num">{d.playerFrequency}</td>
                    <td className="num">{d.rivalFrequency}</td>
                    <td className="num"><input type="number" min={d.floor ?? 1} step={1} value={val} aria-label={`${d.origin}-${d.destination} weekly frequency`} onChange={(e) => setFreq((f) => ({ ...f, [d.routeId]: e.target.value }))} /></td>
                    <td className={`num ${delta === null ? "" : delta >= 0 ? "pos" : "neg"}`} data-testid={`integ-delta-${d.routeId}`} title="Change in weekly profit at the typed frequency, this route and the effect on your others">{delta === null ? "–" : formatMoney(delta, { sign: true })}</td>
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
        <Done item="leases" v={v} label="Fleet reviewed" />
      </section>

      <section className="deal-sec">
        <h2>Cash</h2>
        <p className="hint">{v.cashUsd >= v.reserveUsd ? `${formatMoney(v.cashUsd - v.reserveUsd)} above the reserve.` : `${formatMoney(v.reserveUsd - v.cashUsd)} below the reserve: cut idle capacity or slow orders.`}</p>
        {v.cashMoved && Math.abs(v.cashMoved.closingUsd - v.cashMoved.previewUsd) >= 1000 && (
          <p className="hint" data-testid="integ-cash-moved">Previewed {formatMoney(v.cashMoved.previewUsd)} at signing, {formatMoney(v.cashMoved.closingUsd)} at closing: your cash {formatMoney(v.cashMoved.yoursUsd, { sign: true })} and {v.rivalName}'s {formatMoney(v.cashMoved.theirsUsd, { sign: true })} while both kept flying{Math.abs(v.cashMoved.nameUsd) >= 1000 ? `, the name change ${formatMoney(v.cashMoved.nameUsd, { sign: true })}` : ""}.</p>
        )}
        <Done item="cash" v={v} label="Cash checked" />
      </section>

      <footer className="deal-actions">
        <button type="button" onClick={onClose}>Close</button>
        <button type="button" className="primary" onClick={resume} data-testid="integ-resume">{paused ? "Resume clock" : "Back to the game"}</button>
      </footer>
    </Modal>
  );
}
