import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { applyCommand, brandCostsUsd, combinedCashUsd, DEAL_PARAMS, forceInboundBid, monthlyOwnershipUsd, obsolescenceMultiplier, runDays, startingScenario, stepDay, type SimState } from "@arg/sim";
import { cashOutlook, closingSteps, dealView, integrationFinished, integrationReview, integrationView, offerBlock, offerRisk, previewRisk, reserveChart, REVIEW_DAYS, RISK_TEXT } from "./helpers";

describe("deal helpers", () => {
  const s00: SimState = runDays(startingScenario(airports, aircraftTypes, 2015, { rivalField: "world" }), 125);
  // Rivals start with the player's cash, so none can afford a premium in year one; fund them for the fixture.
  const s0: SimState = { ...s00, rivals: { ...s00.rivals!, airlines: s00.rivals!.airlines.map((a) => ({ ...a, cash: a.cash + 1_500_000_000 })) } };
  const bid = forceInboundBid(s0)!;
  const deal = bid.deals!.active!;
  const rival = bid.rivals!.airlines.find((a) => a.id === deal.rivalId)!;

  it("shows the terms, the combined cash per brand and what the rival brings", () => {
    const v = dealView(bid)!;
    expect(v.rivalName).toBe(rival.name);
    expect(v.premium).toBeCloseTo(deal.terms.priceUsd / deal.targetValueUsd - 1, 9);
    const costs = brandCostsUsd(bid, rival);
    expect(v.brandCost).toEqual(costs);
    expect(v.combinedCash.rival).toBe(combinedCashUsd({ buyerCashUsd: rival.cash, targetCashUsd: bid.world.cash, priceUsd: deal.terms.priceUsd, transitionUsd: costs.rival }));
    expect(v.inherit.aircraftCount).toBe(rival.fleet.length);
    expect(v.inherit.aircraft.reduce((n, a) => n + a.count, 0)).toBe(rival.fleet.length);
    expect(v.inherit.routes).toBe(rival.routes.length);
    // The opening offer funds the rival's brand, so that one can be accepted as is.
    expect(v.brandRefusal.rival).toBeNull();
    expect(dealView(s0)).toBeNull();
  });

  it("inherited orders: priced as leases at the payment the sim will bill, from the first delivery", () => {
    const type = aircraftTypes.find((t) => t.id === rival.fleet[0]!.typeId)!;
    const orders = [{ typeId: type.id, count: 2, deliveryDay: bid.world.day + 400 }, { typeId: type.id, count: 1, deliveryDay: bid.world.day + 90 }];
    const withOrders: SimState = { ...bid, rivals: { ...bid.rivals!, airlines: bid.rivals!.airlines.map((a) => (a.id === rival.id ? { ...a, orders } : a)) } };
    const v = dealView(withOrders)!;
    expect(v.inherit.onOrder).toBe(3);
    expect(v.inherit.firstDeliveryDay).toBe(bid.world.day + 90);
    const expected = orders.reduce((s, o) => s + o.count * monthlyOwnershipUsd(type) * obsolescenceMultiplier(type, o.deliveryDay), 0);
    expect(v.inherit.orderLeaseMonthlyUsd).toBeCloseTo(expected, 6);
  });

  it("the risk preview: the terms on the table are safe; a much higher price risks the offer", () => {
    expect(previewRisk(deal, deal.terms)).toBe("safe");
    expect(previewRisk(deal, { ...deal.terms, priceUsd: deal.terms.priceUsd * 1.3 })).toBe("may_lose");
  });

  it("Make an offer is blocked while a deal is open", () => {
    const other = bid.rivals!.airlines.find((a) => a.id !== deal.rivalId && a.status === "active" && a.routes.length > 0)!;
    expect(offerBlock(bid, other.id)).toContain(deal.rivalName);
  });

  it("the 30-day review appears 30 days after closing, adds up the inherited routes and the profit since, and clears when read", () => {
    let s = applyCommand(bid, { kind: "acceptDeal", brand: "rival" }).state;
    for (let i = 0; i <= DEAL_PARAMS.closingDays; i++) s = stepDay(s);
    const close = s.deals!.integration!.day;
    expect(integrationReview(s)).toBeNull();
    while (s.world.day < close + REVIEW_DAYS) s = stepDay(s);
    const r = integrationReview(s)!;
    const acquired = s.world.routes.filter((x) => s.deals!.acquiredRoutes?.[x.id] === close);
    expect(r.inherited.routes).toBe(acquired.length);
    expect(r.inherited.planned).toBe(acquired.reduce((n, x) => n + x.weeklyFrequency, 0));
    expect(r.inherited.flown).toBeLessThanOrEqual(r.inherited.planned);
    expect(r.profitUsd).toBeCloseTo(s.snapshots.filter((x) => x.day > close && x.day <= close + REVIEW_DAYS).reduce((n, x) => n + x.profit, 0), 3);
    expect(r.read).toBe(false);
    expect(integrationReview(applyCommand(s, { kind: "setIntegrationItem", item: "review", done: true }).state)!.read).toBe(true);
  });

  it("cash outlook: cash at day 30, the low point, and 13 week-ends against the reserve", () => {
    const path = Array.from({ length: 91 }, (_, i) => ({ day: 100 + i + 1, cashUsd: 50e6 - i * 1e6 + (i === 10 ? -5e6 : 0) }));
    const o = cashOutlook(path, 0)!;
    expect(o.cash30Usd).toBe(50e6 - 29e6);
    expect(o).toMatchObject({ lowDay: 130, day30: 130 });
    expect(o.weekly).toHaveLength(13);
    expect(o.weekly[0]!.day).toBe(107);
    expect(o.weeksBelow).toBe(o.weekly.filter((w) => w.cashUsd < 0).length);
    expect(o.weeksBelow).toBeGreaterThan(0);
    expect(cashOutlook(path.slice(0, 20), 0)).toBeNull();
    const c = reserveChart(o.weekly, 0, 200, 40);
    expect(c.points.map((p) => p.tone)).toEqual(o.weekly.map((w) => (w.cashUsd < 0 ? "neg" : "pos")));
    for (const p of c.points) expect(p.tone === "neg" ? p.y > c.reserveY : p.y <= c.reserveY).toBe(true);
  });

  it("after closing, the checklist lists the inherited leases and finishes when every item is ticked", () => {
    let s = applyCommand(bid, { kind: "acceptDeal", brand: "rival" }).state;
    for (let i = 0; i <= DEAL_PARAMS.closingDays; i++) s = stepDay(s);
    const v = integrationView(s)!;
    expect(v.rivalName).toBe(rival.name);
    expect(v.leases.reduce((n, l) => n + l.count, 0)).toBe(rival.fleet.length);
    expect(integrationFinished(v)).toBe(false);
    for (const item of ["duplicates", "commitments", "leases", "cash"]) s = applyCommand(s, { kind: "setIntegrationItem", item, done: true }).state;
    expect(integrationFinished(integrationView(s)!)).toBe(true);
    // Routes cut at closing are listed with their old and new frequency, and the route now flies the new one.
    for (const t of v.trimmed) {
      expect(t.to).toBeLessThan(t.from);
      expect(s.world.routes.find((r) => r.id === t.routeId)!.weeklyFrequency).toBeLessThanOrEqual(t.to);
    }
  });

  it("the cash waterfall adds up to the cash at closing for each name, and the price is a minus", () => {
    const v = dealView(bid)!;
    for (const b of ["player", "rival"] as const) {
      const steps = closingSteps(v, b);
      const total = steps.at(-1)!;
      expect(total.tone).toBe("total");
      expect(total.to).toBeCloseTo(v.combinedCash[b], 6);
      expect(steps.slice(0, -1).reduce((x, st) => x + st.usd, 0)).toBeCloseTo(v.combinedCash[b], 6);
      const price = steps.find((st) => st.label.startsWith("Price"))!;
      expect(price.usd).toBe(-deal.terms.priceUsd);
      expect(price.tone).toBe("neg");
      expect(steps[0]!.usd).toBe(bid.world.cash);
    }
  });

  it("risk words follow who is asking; a first bid well below value is flagged before it is sent", () => {
    expect(RISK_TEXT.inbound.may_lose).toMatch(/above their offer/);
    expect(RISK_TEXT.outbound.may_lose).toMatch(/below their ask/);
    expect(offerRisk(60e6, 85e6)).toBe("may_lose");
    expect(offerRisk(90e6, 85e6)).toBe("may_revise");
    expect(offerRisk(115e6, 85e6)).toBe("safe");
    expect(offerRisk(0, 85e6)).toBeNull();
  });
});
