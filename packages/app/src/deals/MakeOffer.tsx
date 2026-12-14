import { useState } from "react";
import { dealUsd, maxPurchasePriceUsd } from "@arg/sim";
import { bridge } from "../sim/useSim";
import { useUi } from "../store";
import { useToasts } from "../routes/store";
import { Modal } from "../shell/Modal";
import { OFFER_RISK_TEXT, offerBlock, offerRisk } from "./helpers";
import "./deals.css";

/** "Make an offer" for a rival: one cash price. The rival answers at once; the deal review then opens. */
export function MakeOffer({ rivalId, rivalName, suggestedUsd, onClose }: { rivalId: string; rivalName: string; suggestedUsd: number; onClose: () => void }) {
  const setPanel = useUi((s) => s.setDealPanel);
  const push = useToasts((s) => s.push);
  // Start at the suggested price, but never above what the player can pay, so Send is usable from the start.
  const [price, setPrice] = useState(() => {
    const sim0 = bridge.getSim?.() ?? null;
    const air0 = sim0?.rivals?.airlines.find((a) => a.id === rivalId);
    const cap = sim0 && air0 ? maxPurchasePriceUsd(sim0, air0) : Infinity;
    return String(Math.max(1, Math.floor(Math.min(suggestedUsd, cap > 0 ? cap : suggestedUsd) / 1e6)));
  });
  const usd = Math.round(Number(price) * 1e6);
  const sim = bridge.getSim?.() ?? null;
  const air = sim?.rivals?.airlines.find((a) => a.id === rivalId);
  const most = sim && air ? Math.max(0, maxPurchasePriceUsd(sim, air)) : 0;
  const block = sim ? offerBlock(sim, rivalId, Number.isFinite(usd) ? usd : undefined) : "No game is running.";
  const estimate = suggestedUsd / 1.2;
  const risk = offerRisk(usd, estimate);
  const send = () => {
    const r = bridge.dispatch({ kind: "proposeDeal", rivalId, priceUsd: usd });
    if (r && !r.ok) { push("alert", r.error.message); return; }
    onClose();
    if (bridge.getSim?.()?.deals?.active) setPanel("deal");
    else push("alert", `${bridge.getState().notices[0]?.text ?? `${rivalName} turned the offer down.`} It will not talk again for a year.`);
  };
  return (
    <Modal label={`Make an offer for ${rivalName}`} className="dialog deal-offer" initialFocus="input" onClose={onClose}>
      <header className="dialog-head"><h2>Buy {rivalName} for cash</h2></header>
      <div className="deal-offer-body">
        <label>Price, $M<input type="number" min={1} step={1} value={price} onChange={(e) => setPrice(e.target.value)} data-testid="offer-price" /></label>
        <p className="hint">Outside estimates put its value near {dealUsd(estimate)}; its books open when it answers, so the true figure may differ. You can pay up to {dealUsd(Math.floor(most / 1e6) * 1e6)}, counting its cash at closing and keeping your reserve.</p>
        {block ? <p className="deal-risk risk-may_lose">{block}</p> : risk && <p className={`deal-risk risk-${risk}`} data-testid="offer-risk">{OFFER_RISK_TEXT[risk]}</p>}
      </div>
      <footer className="deal-actions">
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" className="primary" disabled={block !== null} onClick={send} data-testid="offer-send">Make the offer</button>
      </footer>
    </Modal>
  );
}
