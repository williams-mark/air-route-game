import { useMemo, useState, type ReactNode } from "react";
import {
  CARD_NAME, IFE_NAME, LOYALTY_NAME, WIFI_NAME, amenitiesOf, cardDealForecast, dayToDate, earlyExitRepayment, ledgerTotals,
  type AmenityCommand, type CardOffer, type CardProduct, type IfeLevel, type SimState, type WifiLevel,
} from "@arg/sim";
import { bridge, useSim } from "../sim/useSim";
import { useToasts } from "../routes/store";
import { formatDate, formatMoney, formatMonthYear } from "../sim/format";
import { ServiceLevels } from "../cabin/ServiceLevels";
import { PRICE, cardRows, eraChoices, loungeRows, loyaltyColumns, loyaltyReach, loyaltySteps, type CardRow, type Choice } from "../service/helpers";
import "../service/service.css";

/** A row of option buttons; locked options are disabled and say from when. */
function Options<T extends string>({ label, choices, value, names, onPick }: { label: string; choices: Choice<T>[]; value: T; names: Record<T, string>; onPick: (v: T) => void }) {
  return (
    <div className="seg svc-seg" role="group" aria-label={label}>
      {choices.map((c) => (
        <button key={c.value} type="button" aria-pressed={c.value === value} disabled={!!c.locked} title={c.locked ?? undefined}
          onClick={() => c.value !== value && onPick(c.value)}>
          {names[c.value]}{c.locked && <small> {c.locked}</small>}
        </button>
      ))}
    </div>
  );
}

/** A thin progress bar with a label, for retrofit progress and card take-up. */
function Meter({ value, label }: { value: number; label: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div className="svc-meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label}>
      <span style={{ width: `${pct}%` }} />
      <em>{label}</em>
    </div>
  );
}

function Tile({ id, title, icon, price, children }: { id: string; title: string; icon: ReactNode; price?: string; children: ReactNode }) {
  return (
    <section className="svc-tile" id={`svc-${id}`} aria-labelledby={`svc-${id}-h`}>
      <header>
        <span className="svc-icon" aria-hidden>{icon}</span>
        <h2 id={`svc-${id}-h`}>{title}</h2>
        {price && <span className="svc-price">{price}</span>}
      </header>
      {children}
    </section>
  );
}

const ic = (d: string) => <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
const ICON = {
  catering: ic("M5 3v8a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 0-3 3-3 6s1 4 3 4v8"),
  ife: ic("M3 5h18v11H3zM8 20h8M12 16v4M10 8.5v4l3.5-2z"),
  wifi: ic("M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01"),
  lounge: ic("M4 18v-6a2 2 0 0 1 4 0v2h8v-2a2 2 0 0 1 4 0v6zM6 18v2M18 18v2M8 14V8a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v6"),
  loyalty: ic("M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"),
  cards: ic("M3 6h18v12H3zM3 10h18M7 15h4"),
  ledger: ic("M4 20V10M10 20V4M16 20v-7M22 20H2"),
};

type Run = (cmd: AmenityCommand, okText?: string) => void;
const signed = (v: number, unit = "") => (Math.abs(v) < 0.5 ? "\u2013" : `${v > 0 ? "+" : "\u2212"}${Math.round(Math.abs(v)).toLocaleString("en-US")}${unit}`);

/** None / Miles / Miles + elite tiers side by side on today's network: cost, who responds, the 30-day outcome, and what a switch does. */
function LoyaltyCompare({ sim, run }: { sim: SimState; run: Run }) {
  const a = amenitiesOf(sim);
  const week = Math.floor(sim.world.day / 7);
  // Recomputed weekly, or when the programme, the deals or the network change: two route-model runs per tier.
  const cols = useMemo(() => loyaltyColumns(sim), [week, a.loyalty, a.cards.length, sim.world.routes.length, sim.world.fleet.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const steps = loyaltySteps(cols);
  const reach = loyaltyReach(sim.world.routes.length);
  return (
    <>
      <table className="svc-compare">
        <thead>
          <tr><th scope="col"><span className="sr-only">Measure</span></th>{cols.map((c) => <th key={c.tier} scope="col" aria-current={c.current || undefined}>{LOYALTY_NAME[c.tier]}</th>)}</tr>
        </thead>
        <tbody>
          <tr className="svc-group"><th scope="rowgroup" colSpan={cols.length + 1}>Operating, next 30 days <span className="dim">· change vs your current programme</span></th></tr>
          <tr><th scope="row">Cost, 30 days</th>{cols.map((c) => <td key={c.tier} className="num">{c.cost30 > 0 ? <>{formatMoney(-c.cost30)}<span className="svc-split dim">{PRICE.loyalty[c.tier]}</span></> : "\u2013"}</td>)}</tr>
          <tr><th scope="row">Passengers a week</th>{cols.map((c) => <td key={c.tier} className="num">{c.current ? "Now" : signed(c.preview.weekly.passengers)}</td>)}</tr>
          <tr><th scope="row">Example route</th>{cols.map((c) => <td key={c.tier} className="num">{!c.current && c.example && Math.abs(c.preview.example!.passengers) >= 0.5 ? <>{c.example} {signed(c.preview.example!.passengers, "/wk")}</> : "\u2013"}</td>)}</tr>
          <tr><th scope="row">Profit, next 30 days</th>{cols.map((c) => <td key={c.tier} className={`num ${c.preview.profit30 < 0 ? "neg" : c.preview.profit30 > 0 ? "pos" : ""}`}>{c.current ? "Now" : formatMoney(c.preview.profit30, { sign: true })}</td>)}</tr>
          <tr data-testid="svc-step"><th scope="row">Step over the tier to its left</th>{cols.map((c, i) => { const st = steps[i]; return (
            <td key={c.tier} className={`num ${st ? (st.profit30 < 0 ? "neg" : st.profit30 > 0 ? "pos" : "") : ""}`}>
              {st ? <>{formatMoney(st.profit30, { sign: true })}<span className="svc-split dim">{signed(st.passengers, " pax/wk")} over {LOYALTY_NAME[st.from]}</span></> : "\u2013"}
            </td>
          ); })}</tr>
          <tr className="svc-group svc-illus"><th scope="rowgroup" colSpan={cols.length + 1}>Card cash, illustrative <span className="dim">· first year, three typical deals, not yet signed</span></th></tr>
          <tr className="svc-illus"><th scope="row">Signing payments</th>{cols.map((c) => <td key={c.tier} className="num">{c.cards ? formatMoney(c.cards.signing, { sign: true }) : "\u2013"}</td>)}</tr>
          <tr className="svc-illus"><th scope="row">Per-cardholder payments</th>{cols.map((c) => <td key={c.tier} className="num" title="Depends on how many members take the card; builds up over the first months">{c.cards ? formatMoney(c.cards.payments, { sign: true }) : "\u2013"}</td>)}</tr>
          <tr><th scope="row">On switching</th>{cols.map((c) => <td key={c.tier} className="svc-switch">{c.current ? "Current" : c.locked ?? c.switching}</td>)}</tr>
          <tr><th scope="row"><span className="sr-only">Choose</span></th>{cols.map((c) => (
            <td key={c.tier}>
              <button type="button" className={c.current ? "" : "primary"} disabled={c.current || !!c.locked} aria-pressed={c.current}
                onClick={() => run({ kind: "setLoyalty", tier: c.tier })}>{c.current ? "Current" : "Choose"}</button>
            </td>
          ))}</tr>
        </tbody>
      </table>
      <p className="svc-basis dim">Operating rows: today's fleet, fares and rivals, at full effect. Card cash is separate and only real once you sign a deal. No switching charge.</p>
      <p className="svc-basis dim" data-testid="svc-reach">
        Who responds: every route, and routes touching your hubs about {reach.hubTimes.basic.toFixed(1)}× ({LOYALTY_NAME.basic}) to {reach.hubTimes.elite.toFixed(1)}× ({LOYALTY_NAME.elite}) as much.
        The effect grows with your network up to {reach.fullRoutes} routes; with {sim.world.routes.length} it is at {Math.round(reach.strength * 100)}%.
      </p>
    </>
  );
}

/** One card product: its running deal (with the signed terms), or the banks' offers with a review step before signing. */
function CardItem({ sim, row, run }: { sim: SimState; row: CardRow; run: Run }) {
  const [review, setReview] = useState<CardOffer | null>(null);
  const [ending, setEnding] = useState(false);
  const day = sim.world.day;
  const forecasts = row.state === "offers" ? row.offers.map((o) => cardDealForecast(sim, o)) : [];
  const holders = `${row.members.toLocaleString("en-US")} cardholders`;
  return (
    <li className={`svc-card svc-card-${row.product}`} data-state={row.state}>
      <div className="svc-card-face" aria-hidden><span>{CARD_NAME[row.product as CardProduct]}</span></div>
      <div className="svc-card-body">
        {row.state === "deal" && (() => {
          const d = row.deal;
          const repay = earlyExitRepayment(d, day);
          return (
            <>
              <p><b>{d.bank}</b> · signed {formatDate(d.startDay)} · {formatMoney(d.bonusUsd)} paid · ${d.feePerMember}/cardholder/yr · ends {formatDate(d.endDay)}</p>
              <p className="dim">{holders}</p>
              {ending ? (
                <div className="svc-review" role="group" aria-label="End deal">
                  <p>{repay > 0 ? <>Ending today repays <b>{formatMoney(repay)}</b> of the signing payment.</> : "The term is served; nothing to repay."}</p>
                  <button type="button" className="primary" onClick={() => { setEnding(false); run({ kind: "endCardDeal", product: row.product }); }}>End deal{repay > 0 ? " and repay" : ""}</button>{" "}
                  <button type="button" onClick={() => setEnding(false)}>Keep</button>
                </div>
              ) : <button type="button" onClick={() => setEnding(true)}>End deal</button>}
            </>
          );
        })()}
        {row.state === "offers" && !review && (
          <table className="svc-offers">
            <thead><tr><th>Bank</th><th>Paid now</th><th>Per cardholder</th><th>Total to {formatMonthYear(forecasts[0]?.endDay ?? day)} (low / base / high)</th><th /></tr></thead>
            <tbody>
              {row.offers.map((o, i) => {
                const f = forecasts[i]!;
                return (
                  <tr key={o.bank}>
                    <td>{o.bank}</td>
                    <td className="num">{formatMoney(o.bonusUsd)}</td>
                    <td className="num">${o.feePerMember}/yr</td>
                    <td className="num">{formatMoney(f.low.total)} / <b>{formatMoney(f.base.total)}</b> / {formatMoney(f.high.total)}</td>
                    <td><button type="button" className="primary" onClick={() => setReview(o)}>Review</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {row.state === "offers" && review && (() => {
          const f = forecasts[row.offers.indexOf(review)] ?? cardDealForecast(sim, review);
          return (
            <div className="svc-review" role="group" aria-label={`Review ${review.bank} offer`}>
              <p><b>{review.bank}</b> · {formatMoney(review.bonusUsd)} now · ${review.feePerMember} per cardholder a year · {f.termYears} years, ends {formatDate(f.endDay)}</p>
              <p>About {Math.round(f.base.avgCardholders).toLocaleString("en-US")} cardholders on average: <b>{formatMoney(f.base.total)}</b> in all ({formatMoney(f.low.total)} to {formatMoney(f.high.total)}).</p>
              <p className="dim">Ending early repays the unserved share of the signing payment. At expiry payments stop until a new deal is signed.</p>
              <button type="button" className="primary" onClick={() => { setReview(null); run({ kind: "signCardDeal", product: row.product, bank: review.bank }); }}>Sign</button>{" "}
              <button type="button" onClick={() => setReview(null)}>Back</button>
            </div>
          );
        })()}
        {row.state === "locked" && <p className="dim">{row.reason}{row.members > 0 ? ` · ${holders}` : ""}</p>}
      </div>
    </li>
  );
}

/** The last 30 game days of the service ledger: costs and income by line, card cash, and cardholders over the period. */
function LedgerTile({ sim }: { sim: SimState }) {
  const t = ledgerTotals(amenitiesOf(sim));
  if (t.days === 0) return null;
  const cost = t.ife + t.wifi + t.lounges + t.loyalty;
  const change = t.cardholdersEnd - t.cardholdersStart;
  const row = (k: string, v: number, cls = "") => <div key={k}><dt>{k}</dt><dd className={`num ${cls}`}>{formatMoney(v)}</dd></div>;
  return (
    <Tile id="ledger" title={`Last ${t.days} days`} icon={ICON.ledger}>
      <div className="svc-ledger">
        <dl aria-label="Costs">
          {row("Entertainment", -t.ife)}{row("Wi-Fi", -t.wifi)}{row("Lounges", -t.lounges)}{row("Loyalty programme", -t.loyalty)}
          {row("Costs", -cost, "neg total")}
        </dl>
        <dl aria-label="Income">
          {row("Card payments", t.cardFees)}{row("Wi-Fi sales", t.wifiSales)}
          {row("Income", t.cardFees + t.wifiSales, "pos total")}
        </dl>
        <dl aria-label="Card cash">
          {row("Signing payments", t.upfront)}{row("Early-exit repayments", -t.repaid)}
          <div><dt>Cardholders</dt><dd className="num">{Math.round(t.cardholdersEnd).toLocaleString("en-US")} <small className="dim">{signed(change)}</small></dd></div>
        </dl>
      </div>
      <p className="svc-basis dim">Signing payments are cash, not revenue. Cardholders are active holders of your cards; programme members are not counted separately.</p>
    </Tile>
  );
}

/** Service & loyalty: catering, entertainment, Wi-Fi, hub lounges, the loyalty programme and co-brand card deals. */
export default function ServiceView() {
  const { day } = useSim();
  const sim = bridge.getSim?.() ?? null;
  const push = useToasts((s) => s.push);
  if (!sim) return <div className="page"><header className="page-head"><h1>Service &amp; loyalty</h1><p>Not available in the mock game.</p></header></div>;

  const a = amenitiesOf(sim);
  const year = dayToDate(day).year;
  const era = eraChoices(year);
  const run: Run = (cmd, okText) => {
    const res = bridge.dispatch(cmd);
    if (res && !res.ok) push("alert", res.error.message);
    else if (okText) push("good", okText);
  };
  const cards = cardRows(sim);
  const lounges = loungeRows(sim);
  const members = cards.reduce((s, c) => s + c.members, 0);
  const allLocked = cards.every((c) => c.state === "locked" && c.members === 0 && c.reason === (cards[0] as { reason?: string }).reason);

  return (
    <div className="page svc-page">
      <header className="page-head">
        <h1>Service &amp; loyalty</h1>
        <p>What passengers get on board and on the ground. Better service wins passengers; each option costs money every day.</p>
      </header>
      <div className="svc-totals" aria-label="Yesterday">
        <div><span>Cost yesterday</span><b className="neg">{formatMoney(-(a.lastCostUsd ?? 0))}</b></div>
        <div><span>Income yesterday</span><b className="pos">{formatMoney(a.lastRevenueUsd ?? 0)}</b></div>
        <div><span>Cardholders</span><b>{members.toLocaleString("en-US")}</b></div>
      </div>
      <div className="svc-grid">
        <Tile id="loyalty" title="Loyalty programme" icon={ICON.loyalty} price={PRICE.loyalty[a.loyalty]}>
          <LoyaltyCompare sim={sim} run={run} />
        </Tile>

        <Tile id="ife" title="Entertainment" icon={ICON.ife} price={PRICE.ife[a.ife]}>
          <Options<IfeLevel> label="In-flight entertainment" choices={era.ife} value={a.ife} names={IFE_NAME} onPick={(level) => run({ kind: "setIfe", level })} />
          {a.ife !== "none" && <Meter value={a.ifeFitted} label={a.ifeFitted >= 1 ? "Whole fleet fitted" : `${Math.round(a.ifeFitted * 100)}% of fleet fitted`} />}
        </Tile>

        <Tile id="wifi" title="Wi-Fi" icon={ICON.wifi} price={PRICE.wifi[a.wifi]}>
          <Options<WifiLevel> label="Wi-Fi" choices={era.wifi} value={a.wifi} names={WIFI_NAME} onPick={(level) => run({ kind: "setWifi", level })} />
          {a.wifi !== "none" && <Meter value={a.wifiFitted} label={a.wifiFitted >= 1 ? "Whole fleet fitted" : `${Math.round(a.wifiFitted * 100)}% of fleet fitted`} />}
        </Tile>

        <Tile id="lounges" title="Lounges" icon={ICON.lounge} price={PRICE.lounge}>
          {lounges.length === 0 ? <p className="dim">Lounges open at hubs.</p> : (
            <ul className="svc-lounges">
              {lounges.map((l) => (
                <li key={l.id}>
                  <button type="button" aria-pressed={l.open} onClick={() => run({ kind: "setLounge", airportId: l.id, open: !l.open })}>
                    <b>{l.id}</b> {l.open ? "Open" : "Closed"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Tile>

        <Tile id="catering" title="Catering" icon={ICON.catering}>
          <ServiceLevels />
        </Tile>

        <Tile id="cards" title="Co-brand cards" icon={ICON.cards} price={allLocked ? undefined : "5-year deals · paid per active cardholder · all three can run at once"}>
          {allLocked ? (
            <div className="svc-cards-locked">
              {cards.map((c) => <div key={c.product} className={`svc-card-${c.product}`}><div className="svc-card-face" aria-hidden><span>{c.name}</span></div></div>)}
              <p className="dim">{(cards[0] as { reason: string }).reason}</p>
            </div>
          ) : (
          <ul className="svc-cards">
            {cards.map((c) => <CardItem key={c.product} sim={sim} row={c} run={run} />)}
          </ul>
          )}
        </Tile>

        <LedgerTile sim={sim} />
      </div>
    </div>
  );
}
