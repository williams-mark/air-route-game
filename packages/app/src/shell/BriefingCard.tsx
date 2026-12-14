import { useEffect, useMemo } from "react";
import { formatMoney } from "../sim/format";
import { bridge, useSimSelector } from "../sim/useSim";
import { useUi } from "../store";
import { briefingOf } from "./briefing";
import { useCreation } from "../routes/store";

/**
 * First-run briefing for a new airline (not the tutorial, which has its own coach): the first week if nothing changes, from the
 * sim itself, and one decision to look at first. Closes on its button, on opening a route or on leaving the map.
 */
export function BriefingCard() {
  const open = useUi((s) => s.briefing && s.view === "map" && !s.startOpen);
  const tutorial = useSimSelector((s) => !!s.tutorial);
  const name = useSimSelector((s) => s.airline.name);
  const hub = useSimSelector((s) => s.airline.hub);
  // Opening the route creator closes the briefing, so the card never covers the creator.
  const creating = useCreation((c) => c.open);
  useEffect(() => { if (creating && useUi.getState().briefing) useUi.setState({ briefing: false }); }, [creating]);
  const sim = open && !tutorial ? bridge.getSim?.() ?? null : null;
  const b = useMemo(() => (sim ? briefingOf(sim) : null), [sim?.world.day, sim?.world.routes]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!b) return null;
  const close = () => useUi.setState({ briefing: false });
  const inspect = () => { if (b.weakest) useUi.getState().select({ kind: "route", id: b.weakest.id }); close(); };
  const tone = (n: number) => (n >= 0 ? "pos" : "neg");
  return (
    <section className="briefing" role="dialog" aria-label="Your first week" data-testid="briefing">
      <h2>{name} at {hub}</h2>
      <p className="hint">{b.routes} route{b.routes === 1 ? "" : "s"}, {b.aircraft} aircraft. Your first week if you change nothing:</p>
      <dl className="briefing-tiles">
        <div><dt>Revenue</dt><dd>{formatMoney(b.revenue)}</dd></div>
        <div><dt>Costs</dt><dd>{formatMoney(b.costs)}</dd></div>
        <div><dt>Profit</dt><dd className={tone(b.profit)}>{formatMoney(b.profit, { sign: true })}</dd></div>
      </dl>
      {/* Two bases, both named (playtest d296682 #3): the simulated week, and today's rate that the Routes list sums. */}
      <p className="hint briefing-split" data-testid="briefing-split" title="The week is simulated day by day, so demand and rival moves change it; today's rate is what the Routes list adds up to now.">
        Routes over the week <b className={tone(b.routesProfit)}>{formatMoney(b.routesProfit, { sign: true })}</b>
        {Math.abs(b.routesToday - b.routesProfit) >= Math.max(1000, 0.02 * Math.abs(b.routesToday)) && <> (today's rate {formatMoney(b.routesToday, { sign: true })} a week)</>}
        {" "}· company costs <b className="neg">{formatMoney(b.companyCosts)}</b>
      </p>
      {b.weakest ? (
        <p>Look first at <b>{b.weakest.origin}–{b.weakest.destination}</b>: <span className={tone(b.weakest.profit)}>{formatMoney(b.weakest.profit, { sign: true })}</span> a week at today's rate, your weakest route.</p>
      ) : <p>You fly nothing yet: open your first route from {hub}.</p>}
      <div className="briefing-actions">
        {b.weakest && <button type="button" className="primary" onClick={inspect}>Inspect {b.weakest.origin}–{b.weakest.destination}</button>}
        <button type="button" onClick={close}>Got it</button>
      </div>
    </section>
  );
}
