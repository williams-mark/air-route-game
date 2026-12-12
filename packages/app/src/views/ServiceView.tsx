import type { ReactNode } from "react";
import {
  CARD_NAME, IFE_NAME, LOYALTY_NAME, WIFI_NAME, amenitiesOf, dayToDate,
  type AmenityCommand, type CardProduct, type IfeLevel, type LoyaltyTier, type WifiLevel,
} from "@arg/sim";
import { bridge, useSim } from "../sim/useSim";
import { useToasts } from "../routes/store";
import { formatDate, formatMoney } from "../sim/format";
import { ServiceLevels } from "../cabin/ServiceLevels";
import { PRICE, cardRows, eraChoices, loungeRows, type Choice } from "../service/helpers";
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
};

/** Service & loyalty: catering, entertainment, Wi-Fi, hub lounges, the loyalty programme and co-brand card deals. */
export default function ServiceView() {
  const { day } = useSim();
  const sim = bridge.getSim?.() ?? null;
  const push = useToasts((s) => s.push);
  if (!sim) return <div className="page"><header className="page-head"><h1>Service &amp; loyalty</h1><p>Not available in the mock game.</p></header></div>;

  const a = amenitiesOf(sim);
  const year = dayToDate(day).year;
  const era = eraChoices(year);
  const run = (cmd: AmenityCommand, okText?: string) => {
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
        <p>What passengers get on board and on the ground. Better service wins passengers from rivals; each option costs money every day.</p>
      </header>
      <div className="svc-totals" aria-label="Yesterday">
        <div><span>Cost yesterday</span><b className="neg">{formatMoney(-(a.lastCostUsd ?? 0))}</b></div>
        <div><span>Income yesterday</span><b className="pos">{formatMoney(a.lastRevenueUsd ?? 0)}</b></div>
        <div><span>Cardholders</span><b>{members.toLocaleString("en-US")}</b></div>
      </div>
      <div className="svc-grid">
        <Tile id="catering" title="Catering" icon={ICON.catering}>
          <ServiceLevels />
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

        <Tile id="loyalty" title="Loyalty programme" icon={ICON.loyalty} price={PRICE.loyalty[a.loyalty]}>
          <Options<LoyaltyTier> label="Loyalty programme" choices={era.loyalty} value={a.loyalty} names={LOYALTY_NAME} onPick={(tier) => run({ kind: "setLoyalty", tier })} />
        </Tile>

        <Tile id="cards" title="Co-brand cards" icon={ICON.cards}>
          {allLocked ? (
            <div className="svc-cards-locked">
              {cards.map((c) => <div key={c.product} className={`svc-card-${c.product}`}><div className="svc-card-face" aria-hidden><span>{c.name}</span></div></div>)}
              <p className="dim">{(cards[0] as { reason: string }).reason}</p>
            </div>
          ) : (
          <ul className="svc-cards">
            {cards.map((c) => (
              <li key={c.product} className={`svc-card svc-card-${c.product}`} data-state={c.state}>
                <div className="svc-card-face" aria-hidden><span>{CARD_NAME[c.product as CardProduct]}</span></div>
                <div className="svc-card-body">
                  {c.state === "deal" && (
                    <>
                      <p><b>{c.deal.bank}</b> · ${c.deal.feePerMember}/cardholder/yr · until {formatDate(c.deal.endDay)}</p>
                      <p className="dim">{c.members.toLocaleString("en-US")} cardholders</p>
                      <button type="button" onClick={() => run({ kind: "endCardDeal", product: c.product })}>End deal</button>
                    </>
                  )}
                  {c.state === "offers" && (
                    <table className="svc-offers">
                      <thead><tr><th>Bank</th><th>Paid now</th><th>Per cardholder</th><th /></tr></thead>
                      <tbody>
                        {c.offers.map((o) => (
                          <tr key={o.bank}>
                            <td>{o.bank}</td>
                            <td className="num">{formatMoney(o.bonusUsd)}</td>
                            <td className="num">${o.feePerMember}/yr</td>
                            <td><button type="button" className="primary" onClick={() => run({ kind: "signCardDeal", product: c.product, bank: o.bank })}>Sign</button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  {c.state === "locked" && <p className="dim">{c.reason}{c.members > 0 ? ` · ${c.members.toLocaleString("en-US")} cardholders` : ""}</p>}
                </div>
              </li>
            ))}
          </ul>
          )}
        </Tile>
      </div>
    </div>
  );
}
