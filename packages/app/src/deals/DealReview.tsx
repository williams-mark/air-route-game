import { useState } from "react";
import { commitmentCostUsd, dealUsd, DEAL_PARAMS, DISPOSAL_PARAMS, type DealBrand, type DealCommitment, type DealTerms } from "@arg/sim";
import { formatDate, formatMoney } from "../sim/format";
import { bridge, useSimSelector } from "../sim/useSim";
import { useUi } from "../store";
import { useToasts } from "../routes/store";
import { Modal } from "../shell/Modal";
import { closingSteps, dealView, previewRisk, RISK_TEXT } from "./helpers";
import { CashWaterfall } from "./CashWaterfall";
import { Signage } from "../ui/Signage";
import { Flap } from "../ui/Flap";
import "./deals.css";

const pct = (x: number) => `${x >= 0 ? "+" : ""}${Math.round(x * 100)}%`;
// Two decimals, so a typed $101.5M or a $8.75M allowance reads back as entered.
const toM = (usd: number) => String(Math.round(usd / 1e4) / 100);
const exactM = (usd: number) => `$${(Math.round(usd / 1e4) / 100).toFixed(2)}M`;
const fromM = (s: string) => Math.round(Number(s) * 1e6);

/** The deal review: one panel for both directions. Figures first, at most a few sentences. */
export function DealReview() {
  const open = useUi((s) => s.dealPanel === "deal");
  const setPanel = useUi((s) => s.setDealPanel);
  const deal = useSimSelector(() => bridge.getSim?.()?.deals?.active ?? null);
  useSimSelector((s) => s.day);
  if (!open || !deal) return null;
  const sim = bridge.getSim?.();
  const v = sim ? dealView(sim) : null;
  if (!sim || !v) return null;
  return <DealReviewBody key={`${deal.id}:${deal.round}:${deal.status}`} v={v} onClose={() => setPanel(null)} />;
}

function DealReviewBody({ v, onClose }: { v: NonNullable<ReturnType<typeof dealView>>; onClose: () => void }) {
  const push = useToasts((s) => s.push);
  const { deal } = v;
  const inbound = deal.direction === "inbound";
  const offered = deal.status === "offered";
  const canCounter = offered && deal.round === 0;
  const routes = bridge.getSim?.()?.world.routes ?? [];
  const [price, setPrice] = useState(toM(deal.terms.priceUsd));
  const [transition, setTransition] = useState(toM(deal.terms.transitionUsd));
  const [commitRoute, setCommitRoute] = useState("");
  const [commitFreq, setCommitFreq] = useState("");
  const [commitWeeks, setCommitWeeks] = useState(String(DEAL_PARAMS.maxCommitmentWeeks));

  const commitment: DealCommitment | undefined = inbound && commitRoute
    ? { routeId: commitRoute, minFrequency: Math.max(1, Math.round(Number(commitFreq) || 0)), weeks: Math.max(1, Math.round(Number(commitWeeks) || 0)) }
    : undefined;
  // A field left at the shown (rounded) figure means the exact terms on the table, not the rounded amount.
  const exact = (field: string, usd: number) => (field === toM(usd) ? usd : fromM(field));
  const ask: DealTerms = { priceUsd: exact(price, deal.terms.priceUsd), transitionUsd: inbound ? exact(transition, deal.terms.transitionUsd) : deal.terms.transitionUsd, ...(commitment ? { commitment } : {}) };
  // What the commitment would cost the buyer, from the route's weekly profit today (the buyer's own rule), so the price trade is visible.
  const commitR = commitment ? routes.find((r) => r.id === commitment.routeId) : undefined;
  const commitProfit = commitR ? bridge.getSim?.()?.routeReports[commitR.id]?.evaluation.profit : undefined;
  const commitCost = commitR && commitment && commitProfit !== undefined
    ? (() => {
      const c = commitmentCostUsd({ weeklyProfitUsd: commitProfit, currentFrequency: commitR.weeklyFrequency, minFrequency: Math.min(commitment.minFrequency, commitR.weeklyFrequency), weeks: Math.min(commitment.weeks, DEAL_PARAMS.maxCommitmentWeeks) });
      return c.totalUsd > 0
        ? `${commitR.origin}-${commitR.destination} loses ${formatMoney(c.weeklyUsd)} a week at that frequency. Keeping it costs ${v.rivalName} about ${formatMoney(c.totalUsd)}, which comes off its top price.`
        : `${commitR.origin}-${commitR.destination} earns ${formatMoney(commitProfit)} a week, so keeping it costs ${v.rivalName} nothing.`;
    })()
    : null;
  const askValid = Number.isFinite(ask.priceUsd) && ask.priceUsd > 0 && Number.isFinite(ask.transitionUsd) && ask.transitionUsd >= 0;
  const risk = askValid ? previewRisk(deal, ask) : null;

  // A refusal shows inside the dialog too: a toast alone sits behind the modal, and the button seemed to do nothing.
  const [refused, setRefused] = useState<string | null>(null);
  const send = (cmd: Parameters<typeof bridge.dispatch>[0], after?: () => void) => {
    const r = bridge.dispatch(cmd);
    if (r && !r.ok) { setRefused(r.error.message); push("alert", r.error.message); }
    else { setRefused(null); after?.(); }
  };
  const accept = (brand: DealBrand) => send({ kind: "acceptDeal", brand });
  const decline = () => send({ kind: "declineDeal" }, onClose);
  // A counter that ends the talks closes the panel (no deal is left); the rival's answer is then shown as a toast.
  const counter = () => send({ kind: "counterDeal", priceUsd: ask.priceUsd, ...(inbound ? { transitionUsd: ask.transitionUsd } : {}), ...(commitment ? { commitment } : {}) }, () => {
    if (!bridge.getSim?.()?.deals?.active) push("alert", bridge.getState().notices[0]?.text ?? `${v.rivalName} ended the talks.`);
  });

  const title = inbound ? `${v.rivalName} offers ${dealUsd(deal.terms.priceUsd)} for ${v.playerName}` : `Buy ${v.rivalName} for ${dealUsd(deal.terms.priceUsd)}`;
  const when = offered ? `Reply by ${formatDate(deal.replyBy)}` : deal.status === "accepted" && deal.closingDay !== undefined ? `Agreed. Closes ${formatDate(deal.closingDay)}` : "Talks ended";
  const brandName = (b: DealBrand) => (b === "player" ? v.playerName : v.rivalName);
  const committed = deal.terms.commitment ? routes.find((r) => r.id === deal.terms.commitment!.routeId) : undefined;
  // Whose name the waterfall shows: the chosen one once agreed, else the first the player can accept (else the cheaper).
  const shownBrand: DealBrand = deal.brand ?? (v.brandRefusal.player === null ? "player" : v.brandRefusal.rival === null ? "rival" : v.brandCost.player <= v.brandCost.rival ? "player" : "rival");
  // The most the player can pay and still hold the reserve at closing: the same sum as the waterfall's last line (Accept checks exactly this).
  const canPay = Math.max(0, v.buyerCashUsd + (inbound ? 0 : v.targetCashUsd - v.brandCost[shownBrand]) - v.reserveUsd);
  const who = inbound
    ? `${v.rivalName} buys out your shareholders, and you run the combined airline. ${v.rivalName} leaves the rival table, and its cash joins yours.`
    : `You take over ${v.rivalName} and its cash. The price goes to its shareholders.`;
  // A disabled Accept says what would unlock it: on an inbound deal the usual block is the rebrand allowance.
  const why = (b: DealBrand): string | null => {
    const r = v.brandRefusal[b];
    if (r === null) return null;
    const short = v.brandCost[b] - deal.terms.transitionUsd;
    return inbound && short > 0 ? `Needs ${formatMoney(short)} more rebrand allowance. Counter to ask for it.` : r;
  };

  return (
    <Modal label={title} className="dialog deal-review" initialFocus="h1" onClose={onClose}>
      <header className="deal-head">
        <Signage className="deal-kicker" code={inbound ? "IN" : "OUT"} label={inbound ? "Takeover offer" : "Your offer"} status={when} tone={offered ? "hold" : deal.status === "accepted" ? "go" : "alert"} />
        <h1 tabIndex={-1}>{title}</h1>
        {inbound && deal.reason && <p className="deal-reason">{deal.reason}</p>}
        <p className="deal-who">{who}</p>
      </header>

      {!inbound && offered && canPay < deal.terms.priceUsd && <p className="deal-risk risk-may_lose" data-testid="deal-short">The ask is {formatMoney(deal.terms.priceUsd - canPay)} more than you can pay and keep your reserve at closing. Counter lower, or raise cash first.</p>}
      {deal.reply && (deal.round > 0 || !inbound) && <blockquote className="deal-reply">{deal.reply}</blockquote>}

      <dl className="deal-figs">
        <div><dt>Price</dt><dd><Flap text={dealUsd(deal.terms.priceUsd)} /></dd></div>
        <div><dt>{inbound ? "Your value" : "Its value"}</dt><dd><Flap text={dealUsd(v.targetValueUsd)} /></dd></div>
        <div><dt>Premium</dt><dd className={v.premium >= 0 ? "pos" : "neg"}><Flap text={pct(v.premium)} /></dd></div>
        {!inbound && <div title="Your cash plus its cash at closing, less the rebrand and the reserve you must keep."><dt>You can pay</dt><dd className={canPay < deal.terms.priceUsd ? "neg" : ""} data-testid="deal-can-pay">{dealUsd(canPay)}</dd></div>}
        {inbound && <div title="The most the combined airline may spend on the change of name. Cash pays only the chosen name's actual cost."><dt>Rebrand allowance</dt><dd><Flap text={exactM(deal.terms.transitionUsd)} /></dd></div>}
      </dl>

      <section className="deal-sec" aria-label="Cash at closing">
        <h2>Cash at closing, as {brandName(shownBrand)}, at today's balances</h2>
        {!inbound && (() => {
          // Who pays the price: your cash above the reserve first, then its cash at closing (net of the rebrand).
          const own = Math.min(deal.terms.priceUsd, Math.max(0, v.buyerCashUsd - v.reserveUsd));
          // Cash already below the reserve has to be made good from its cash too.
          const gap = deal.terms.priceUsd - own + Math.max(0, v.reserveUsd - v.buyerCashUsd);
          const theirs = Math.min(gap, Math.max(0, v.targetCashUsd - v.brandCost[shownBrand]));
          return <p className="hint" data-testid="deal-funding">{gap <= 0 ? `Your cash above the reserve covers the whole price.` : `${own > 0 ? `Your cash above the reserve covers ${dealUsd(own)}, leaving` : `Your cash is not above the reserve, so you have`} a funding gap of ${dealUsd(gap)}. Its cash at closing covers ${dealUsd(theirs)} of that${gap - theirs > 0 ? `; ${dealUsd(gap - theirs)} is still short` : ""}.`}</p>;
        })()}
        <CashWaterfall steps={closingSteps(v, shownBrand)} reserveUsd={v.reserveUsd} />
        <p className="hint" data-testid="deal-will-move">Both airlines keep flying until closing, so this figure will move; the checklist after closing shows by how much.</p>
      </section>

      <section className="deal-sec" aria-label="What the combined airline adds">
        <h2>{v.rivalName} brings</h2>
        <ul className="deal-chips">
          <li><strong>{v.inherit.routes}</strong> routes{v.inherit.sharedRoutes.length > 0 ? `, ${v.inherit.sharedRoutes.length} shared with yours` : ""}</li>
          <li><strong>{v.inherit.aircraftCount}</strong> aircraft{v.inherit.onOrder > 0 ? ` + ${v.inherit.onOrder} on order` : ""}</li>
          <li><strong>{formatMoney(v.inherit.leaseMonthlyUsd)}</strong> leases a month</li>
          {v.inherit.onOrder > 0 && <li data-testid="deal-orders"><strong>{v.inherit.onOrder}</strong> arriving as leases from {formatDate(v.inherit.firstDeliveryDay!)}, <strong>{formatMoney(v.inherit.orderLeaseMonthlyUsd)}</strong> a month more</li>}
          {v.inherit.hub && <li>Hub <strong>{v.inherit.hub}</strong>{v.inherit.outstations.length > 0 ? ` · ${v.inherit.outstations.join(", ")}` : ""}</li>}
        </ul>
        {v.inherit.returnFees.length > 0 && <p className="hint" data-testid="deal-return-fees">Returning an inherited lease early costs {DISPOSAL_PARAMS.leaseTerminationMonths} months of its lease: {v.inherit.returnFees.slice(0, 3).map((f) => `${f.name} ${formatMoney(f.feeUsd)}`).join(", ")}{v.inherit.returnFees.length > 3 ? " and others" : ""}.</p>}
        <ul className="deal-types">
          {v.inherit.aircraft.map((a) => <li key={a.typeId}>{a.count} × {a.name}</li>)}
        </ul>
        {v.inherit.sharedRoutes.length > 0 && (
          <p className="hint">Shared: {v.inherit.sharedRoutes.slice(0, 6).map((r) => `${r.origin}-${r.destination}`).join(", ")}{v.inherit.sharedRoutes.length > 6 ? ` and ${v.inherit.sharedRoutes.length - 6} more` : ""}. Their schedules are added together at closing.</p>
        )}
      </section>

      {deal.terms.commitment && (
        <p className="deal-commit">Commitment: the combined airline keeps {committed ? `${committed.origin}-${committed.destination}` : deal.terms.commitment.routeId} at {deal.terms.commitment.minFrequency}/wk or more for {deal.terms.commitment.weeks} weeks.{(deal.terms.commitment.weeklyCostUsd ?? 0) > 0 ? ` It loses ${formatMoney(deal.terms.commitment.weeklyCostUsd!)} a week; that came off the price.` : ""}</p>
      )}

      <section className="deal-sec" aria-label="Name after closing">
        <h2>{offered ? "Accept, and fly as" : `Flies as ${brandName(deal.brand ?? "player")} after closing`}</h2>
        <div className="deal-brands">
          {(["player", "rival"] as const).map((b) => {
            const refusal = v.brandRefusal[b];
            const cash = v.combinedCash[b];
            const low = cash < v.reserveUsd;
            const chosen = deal.brand === b;
            return (
              <div key={b} className={`deal-brand ${chosen ? "chosen" : ""}`}>
                <div className="deal-board" aria-hidden="true"><span>{brandName(b)}</span></div>
                <dl>
                  <div><dt>Repaint and rebrand</dt><dd>{formatMoney(v.brandCost[b])}</dd></div>
                  <div><dt>Cash at closing</dt><dd className={low ? "neg" : ""}>{formatMoney(cash)}</dd></div>
                </dl>
                {offered && <button type="button" className="primary" disabled={refusal !== null} onClick={() => accept(b)} data-testid={`deal-accept-${b}`}>Accept as {brandName(b)}</button>}
                {offered && refusal && <p className="hint deal-why">{why(b)}</p>}
              </div>
            );
          })}
        </div>
        <p className="hint">Acquired routes count toward scenario goals after {DEAL_PARAMS.acquiredCountWeeks} weeks under your flag.</p>
      </section>

      {canCounter && (
        <details className="deal-counter">
          <summary>Counter once</summary>
          <div className="deal-form">
            <label>Price, $M<input type="number" min={1} step={0.01} value={price} onChange={(e) => setPrice(e.target.value)} data-testid="deal-price" /></label>
            {inbound && <label>Rebrand allowance, $M<input type="number" min={0} step={0.01} value={transition} onChange={(e) => setTransition(e.target.value)} /></label>}
            {inbound && routes.length > 0 && (
              <>
                <label>Route they must keep<select value={commitRoute} onChange={(e) => { setCommitRoute(e.target.value); const r = routes.find((x) => x.id === e.target.value); if (r) setCommitFreq(String(r.weeklyFrequency)); }}>
                  <option value="">No commitment</option>
                  {routes.map((r) => <option key={r.id} value={r.id}>{r.origin}-{r.destination} ({r.weeklyFrequency}/wk)</option>)}
                </select></label>
                {commitRoute && <label>At least, flights a week<input type="number" min={1} step={1} value={commitFreq} onChange={(e) => setCommitFreq(e.target.value)} /></label>}
                {commitRoute && <label>For weeks<input type="number" min={1} max={DEAL_PARAMS.maxCommitmentWeeks} step={1} value={commitWeeks} onChange={(e) => setCommitWeeks(e.target.value)} /></label>}
              </>
            )}
          </div>
          {commitCost && <p className="hint" data-testid="deal-commit-cost">{commitCost}</p>}
          {risk && <p className={`deal-risk risk-${risk}`} data-testid="deal-risk">{RISK_TEXT[deal.direction][risk]}</p>}
          <button type="button" className="primary" disabled={!askValid} onClick={counter} data-testid="deal-counter-send">Send counter</button>
        </details>
      )}

      {refused && <p className="deal-risk risk-may_lose" role="alert" data-testid="deal-refused">{refused}</p>}
      <footer className="deal-actions">
        {offered && <button type="button" onClick={decline} data-testid="deal-decline">Decline</button>}
        <button type="button" onClick={onClose}>{offered ? "Decide later" : "Close"}</button>
      </footer>
    </Modal>
  );
}
