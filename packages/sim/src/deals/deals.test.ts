import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { applyCommand, makeSave, parseSave, runDays, startingScenario, stepDay, type SimState } from "../index";
import {
  COMMITMENT_WARN_DAYS, DEAL_PARAMS, answerBuyerCounter, answerSellerBid, brandCostsUsd, buyerPriceCapUsd, combinedCashUsd, commitmentCostUsd, counterRisk, forceInboundBid, inboundBid,
  fitInheritedFrequencies, maxPurchasePriceUsd, MERGE_FIT_SHARE, mergeRival, openingBidUsd, playerReserveUsd, reviewDeals, rivalDealValueUsd, type Deal,
} from "./index";
import { makeRng } from "../rng";
import { countedRoutes } from "../campaign/campaign";

const M = 1e6;

describe("deal arithmetic (the proposal's worked example)", () => {
  it("Sorrel $270M, price $204M, Lakefront $70M, transition $12M: combined cash $124M", () => {
    expect(combinedCashUsd({ buyerCashUsd: 270 * M, priceUsd: 204 * M, targetCashUsd: 70 * M, transitionUsd: 12 * M })).toBe(124 * M);
  });

  it("a $215M counter comes back at $204M with the own-cash reason, the commitment and the transition budget", () => {
    const current = { priceUsd: 192 * M, transitionUsd: 8 * M };
    const ans = answerBuyerCounter({
      ask: { priceUsd: 215 * M, transitionUsd: 12 * M, commitment: { routeId: "route-2", minFrequency: 8, weeks: 13 } },
      buyerName: "Sorrel Aviation", targetValueUsd: 160 * M, maxPremium: 0.35, buyerCashUsd: 270 * M, buyerReserveUsd: 60 * M,
      maxTransitionUsd: 20 * M, committedRouteFrequency: 10, current,
    });
    expect(ans.outcome).toBe("revise");
    expect(ans.terms.priceUsd).toBe(204 * M);
    expect(ans.terms.priceUsd / (160 * M) - 1).toBeCloseTo(0.275, 6);
    expect(ans.terms.transitionUsd).toBe(12 * M);
    expect(ans.terms.commitment).toEqual({ routeId: "route-2", minFrequency: 8, weeks: 13, weeklyCostUsd: 0 });
    expect(ans.reply).toContain("$60M");
    expect(ans.reply).toContain("$55M");
    expect(ans.reply).toContain("$66M");
  });

  it("asks inside the limit are accepted; far beyond it the buyer walks away; commitments are trimmed to the schedule", () => {
    const base = { buyerName: "S", targetValueUsd: 160 * M, maxPremium: 0.35, buyerCashUsd: 270 * M, buyerReserveUsd: 60 * M, maxTransitionUsd: 20 * M, current: { priceUsd: 192 * M, transitionUsd: 8 * M } };
    const ok = answerBuyerCounter({ ...base, ask: { priceUsd: 200 * M, transitionUsd: 8 * M, commitment: { routeId: "r", minFrequency: 30, weeks: 99 } }, committedRouteFrequency: 14 });
    expect(ok.outcome).toBe("accept");
    expect(ok.terms.commitment).toEqual({ routeId: "r", minFrequency: 14, weeks: DEAL_PARAMS.maxCommitmentWeeks, weeklyCostUsd: 0 });
    const cap = buyerPriceCapUsd({ ...base, transitionUsd: 8 * M }).capUsd;
    const gone = answerBuyerCounter({ ...base, ask: { priceUsd: cap * 1.2, transitionUsd: 8 * M }, committedRouteFrequency: 0 });
    expect(gone.outcome).toBe("decline");
    expect(gone.terms).toEqual(base.current);
  });

  it("a commitment on a losing route costs price: the cap falls by weeks times the weekly loss, and the reply says so", () => {
    expect(commitmentCostUsd({ weeklyProfitUsd: -40_000, currentFrequency: 10, minFrequency: 5, weeks: 13 })).toEqual({ weeklyUsd: 20_000, totalUsd: 260_000 });
    expect(commitmentCostUsd({ weeklyProfitUsd: 90_000, currentFrequency: 10, minFrequency: 10, weeks: 26 }).totalUsd).toBe(0);
    const base = { buyerName: "Sorrel", targetValueUsd: 160 * M, maxPremium: 0.35, buyerCashUsd: 900 * M, buyerReserveUsd: 60 * M, maxTransitionUsd: 20 * M,
      committedRouteFrequency: 10, committedRouteName: "LAX-SJC", current: { priceUsd: 180 * M, transitionUsd: 8 * M } };
    const ask = { priceUsd: 215 * M, transitionUsd: 8 * M, commitment: { routeId: "r", minFrequency: 10, weeks: 26 } };
    const free = answerBuyerCounter({ ...base, ask, committedRouteProfitUsd: 50_000 });
    const dear = answerBuyerCounter({ ...base, ask, committedRouteProfitUsd: -200_000 });
    expect(free.terms.priceUsd - dear.terms.priceUsd).toBeGreaterThanOrEqual(26 * 200_000 - M);
    expect(free.terms.priceUsd - dear.terms.priceUsd).toBeLessThanOrEqual(26 * 200_000 + M);
    expect(dear.terms.commitment?.weeklyCostUsd).toBe(200_000);
    expect(dear.reply).toMatch(/LAX-SJC .*costs it \$5\.2M/);
    expect(free.reply).toMatch(/costs it nothing/);
  });

  it("the risk preview never says an inbound counter is safe or merely revisable when it would end the talks", () => {
    const rng = makeRng(42);
    for (let i = 0; i < 2000; i++) {
      const value = (50 + 500 * rng()) * M;
      const cash = value * (0.5 + 3 * rng());
      const reserve = (25 + 100 * rng()) * M;
      const openPremium = 0.15 + 0.1 * rng();
      const maxPremium = Math.min(0.4, openPremium + 0.05 + 0.1 * rng());
      const maxT = (3 + 20 * rng()) * M;
      const price = openingBidUsd({ targetValueUsd: value, openPremium, maxPremium, maxTransitionUsd: maxT, buyerCashUsd: cash, buyerReserveUsd: reserve });
      if (price < value * 1.05) continue; // no bid
      const current = { priceUsd: price, transitionUsd: maxT * rng() };
      const ask = { priceUsd: price * (0.9 + 0.3 * rng()), transitionUsd: maxT * 1.2 * rng() };
      const risk = counterRisk(current, ask, "inbound");
      const ans = answerBuyerCounter({ ask, buyerName: "B", targetValueUsd: value, maxPremium, buyerCashUsd: cash, buyerReserveUsd: reserve, maxTransitionUsd: maxT, committedRouteFrequency: 0, current });
      if (risk !== "may_lose") expect(ans.outcome).not.toBe("decline");
    }
  });

  it("a seller answers a first bid, then a counter, on its floor", () => {
    const v = 100 * M;
    expect(answerSellerBid({ priceUsd: 130 * M, sellerName: "R", targetValueUsd: v, floorPremium: 0.2, firstBid: true }).outcome).toBe("accept");
    const ask = answerSellerBid({ priceUsd: 100 * M, sellerName: "R", targetValueUsd: v, floorPremium: 0.2, firstBid: true });
    expect(ask).toMatchObject({ outcome: "revise", priceUsd: 126 * M });
    expect(answerSellerBid({ priceUsd: 70 * M, sellerName: "R", targetValueUsd: v, floorPremium: 0.2, firstBid: true }).outcome).toBe("decline");
    expect(answerSellerBid({ priceUsd: 110 * M, sellerName: "R", targetValueUsd: v, floorPremium: 0.2, firstBid: false })).toMatchObject({ outcome: "revise", priceUsd: 120 * M });
    expect(answerSellerBid({ priceUsd: 100 * M, sellerName: "R", targetValueUsd: v, floorPremium: 0.2, firstBid: false }).outcome).toBe("decline");
    expect(counterRisk({ priceUsd: 126 * M, transitionUsd: 0 }, { priceUsd: 115 * M, transitionUsd: 0 }, "outbound")).toBe("may_revise");
  });
});

describe("deal engine", () => {
  // A world-field game four months in: the monthly value rests on 120 days of results, so rivals may bid. Rivals start with the
  // player's cash (owner, 20 Dec 2026), so none can pay a premium this early; these tests are about the deal engine, so every rival
  // is handed $1.5B more cash first.
  const s00: SimState = runDays(startingScenario(airports, aircraftTypes, 2015, { rivalField: "world" }), 125);
  const s0: SimState = { ...s00, rivals: { ...s00.rivals!, airlines: s00.rivals!.airlines.map((a) => ({ ...a, cash: a.cash + 1_500_000_000 })) } };
  const bid = forceInboundBid(s0)!;
  const deal = bid.deals!.active!;
  const rivalOf = (s: SimState, id = deal.rivalId) => s.rivals!.airlines.find((a) => a.id === id)!;
  const ok = <T extends { ok: boolean }>(r: T) => { expect(r).toMatchObject({ ok: true }); return r; };

  it("a forced bid opens an inbound offer and pauses the clock", () => {
    expect(deal).toMatchObject({ direction: "inbound", status: "offered", round: 0 });
    expect(deal.terms.priceUsd).toBeGreaterThan(deal.targetValueUsd * 1.05);
    expect(bid.speed).toBe(0);
    expect(deal.reason.length).toBeGreaterThan(10);
    // The rival's own brand is funded; the player's may not be.
    expect(deal.terms.transitionUsd).toBe(brandCostsUsd(bid, rivalOf(bid)).rival);
  });

  it("one counter only; then accept, close on day 30, and the merge happens exactly once", () => {
    const c = applyCommand(bid, { kind: "counterDeal", priceUsd: deal.terms.priceUsd, transitionUsd: Math.max(...Object.values(brandCostsUsd(bid, rivalOf(bid)))) });
    ok(c.result);
    const twice = applyCommand(c.state, { kind: "counterDeal", priceUsd: deal.terms.priceUsd });
    expect(twice.result).toMatchObject({ ok: false, error: "deal_refused" });
    const a = applyCommand(c.state, { kind: "acceptDeal", brand: "player" });
    ok(a.result);
    const accepted = a.state.deals!.active!;
    expect(accepted.closingDay).toBe(bid.world.day + DEAL_PARAMS.closingDays);

    const rivalBefore = rivalOf(a.state);
    let s = a.state;
    while (s.world.day < accepted.closingDay! - 1) s = stepDay(s);
    const eve = s;
    const fleetBefore = eve.world.fleet.length;
    s = stepDay(s);
    expect(s.deals!.active).toBeNull();
    expect(s.deals!.log.at(-1)).toMatchObject({ status: "closed", id: accepted.id });
    // The checklist can compare the preview at signing with closing: both are kept, and each adds up the same way.
    expect(accepted.signing).toBeDefined();
    const integ = s.deals!.integration!;
    expect(integ.signing).toEqual(accepted.signing);
    for (const c of [integ.signing!, integ.closing!]) expect(c.cashUsd).toBeCloseTo(combinedCashUsd({ buyerCashUsd: c.buyerCashUsd, targetCashUsd: c.targetCashUsd, priceUsd: accepted.terms.priceUsd, transitionUsd: c.transitionUsd }), 4);
    expect(integ.closing!.targetCashUsd).toBeCloseTo(eve.world.cash, -6);
    const gone = rivalOf(s);
    expect(gone.status).toBe("acquired");
    expect(gone.fleet).toEqual([]);
    expect(s.world.fleet.length).toBeGreaterThan(fleetBefore);
    expect(s.airlineName).toBe(bid.airlineName);
    expect(s.speed).toBe(0);
    expect(s.deals!.integration!.inheritedAircraft.length).toBeGreaterThanOrEqual(rivalBefore.fleet.length);

    // Campaign rule: acquired routes count toward goals only after the waiting weeks; routes the player opened count at once.
    const acquired = Object.keys(s.deals!.acquiredRoutes ?? {}).filter((id) => s.world.routes.some((r) => r.id === id));
    expect(acquired.length).toBeGreaterThan(0);
    expect(countedRoutes(s)).toBe(s.world.routes.length - acquired.length);
    const tagged = { ...s, world: { ...s.world, day: s.world.day + DEAL_PARAMS.acquiredCountWeeks * 7 } };
    expect(countedRoutes(tagged)).toBe(s.world.routes.length);

    // Save the eve, reload, close: the same single merge. Save after closing, reload, run on: no second transfer.
    const reload = (x: SimState) => { const b = parseSave(JSON.stringify(makeSave(x, { appVersion: "t", savedAt: "x" }))); if (!b.ok) throw new Error("load"); return b.save.state; };
    const again = stepDay(reload(eve));
    expect(again.world.fleet.map((f) => f.id)).toEqual(s.world.fleet.map((f) => f.id));
    expect(again.world.cash).toBeCloseTo(s.world.cash, 2);
    const later = runDays(reload(s), 10);
    expect(later.deals!.log.filter((r) => r.status === "closed")).toHaveLength(1);
    expect(later.world.fleet.filter((f) => s.deals!.integration!.inheritedAircraft.includes(f.id))).toHaveLength(s.deals!.integration!.inheritedAircraft.length);
    expect(rivalOf(later).fleet).toEqual([]);
    expect(rivalOf(later).routes).toEqual([]);
    expect(later.rivals!.news.filter((n) => n.rivalId === deal.rivalId && n.day > s.world.day)).toEqual([]);
  });

  it("the brand budget decides which name can survive", () => {
    const costs = brandCostsUsd(bid, rivalOf(bid));
    if (costs.player > deal.terms.transitionUsd) {
      const r = applyCommand(bid, { kind: "acceptDeal", brand: "player" });
      expect(r.result).toMatchObject({ ok: false, error: "deal_refused" });
    }
    const r = applyCommand(bid, { kind: "acceptDeal", brand: "rival" });
    ok(r.result);
    let s = r.state;
    for (let i = 0; i <= DEAL_PARAMS.closingDays; i++) s = stepDay(s);
    expect(s.airlineName).toBe(deal.rivalName);
  });

  it("merge cash and transfer: inbound and outbound give the same airline for the same terms", () => {
    const accepted = (direction: Deal["direction"]): Deal => ({ ...deal, direction, status: "accepted", brand: "player", closingDay: bid.world.day });
    const inbound = mergeRival(bid, accepted("inbound"));
    const outbound = mergeRival(bid, accepted("outbound"));
    const rival = rivalOf(bid);
    const t = brandCostsUsd(bid, rival).player;
    const expected = combinedCashUsd({ buyerCashUsd: rival.cash, targetCashUsd: bid.world.cash, priceUsd: deal.terms.priceUsd, transitionUsd: t });
    expect(inbound.world.cash).toBeCloseTo(expected, 4);
    expect(outbound.world.cash).toBeCloseTo(expected, 4);
    expect(outbound.world.fleet).toEqual(inbound.world.fleet);
    expect(outbound.world.routes).toEqual(inbound.world.routes);
    expect(outbound.orders).toEqual(inbound.orders);
    expect(outbound.world.ownedHubs).toEqual(inbound.world.ownedHubs);
    // Every rival aircraft, order and route arrives once.
    const added = inbound.world.fleet.length - bid.world.fleet.length;
    expect(added).toBe(rival.fleet.length + (rival.orders ?? []).reduce((n, o) => n + o.count, 0));
    const dup = inbound.deals!.integration!.duplicates.length;
    expect(inbound.world.routes.length - bid.world.routes.length).toBe(rival.routes.length - dup);
    // The rival's hub becomes a hub, its outstations stay outstations; routes start at a base; aircraft sit where their flying starts.
    expect(inbound.world.ownedHubs).toContain(rival.bases[0]);
    for (const o of rival.outstations ?? []) {
      expect(inbound.outstations).toContain(o);
      expect(inbound.world.ownedHubs).not.toContain(o);
    }
    const bases = new Set([...inbound.world.ownedHubs!, ...(inbound.outstations ?? [])]);
    for (const r of inbound.world.routes) expect(bases.has(r.origin)).toBe(true);
    const inheritedIds = new Set(inbound.deals!.integration!.inheritedAircraft);
    for (const ac of inbound.world.fleet) if (inheritedIds.has(ac.id)) expect(bases.has(ac.hubId!)).toBe(true);
    // The cash log explains the change in two lines.
    const lines = inbound.world.cashLog!.slice(-2);
    expect(lines[0]!.amountUsd + lines[1]!.amountUsd).toBeCloseTo(inbound.world.cash - bid.world.cash, 4);
    // The deal record carries the same one-time cash, so the value bridge can show it on its own line.
    expect(inbound.deals!.log.at(-1)!.cashUsd).toBeCloseTo(lines[0]!.amountUsd + lines[1]!.amountUsd, 4);
  });

  it("a buyer that can no longer pay at closing fails the deal and nothing moves", () => {
    const a = applyCommand(bid, { kind: "acceptDeal", brand: "rival" }).state;
    let s = a;
    while (s.world.day < a.deals!.active!.closingDay! - 1) s = stepDay(s);
    s = { ...s, rivals: { ...s.rivals!, airlines: s.rivals!.airlines.map((x) => (x.id === deal.rivalId ? { ...x, cash: 1 } : x)) } };
    const fleet = s.world.fleet.length;
    const after = stepDay(s);
    expect(after.deals!.active).toBeNull();
    expect(after.deals!.log.at(-1)).toMatchObject({ status: "failed" });
    expect(after.world.fleet.length).toBe(fleet);
    expect(rivalOf(after).status).toBe("active");
    expect(after.deals!.cooldownUntil[deal.rivalId]).toBe(after.world.day + DEAL_PARAMS.cooldownDays);
  });

  it("a commitment floor blocks cuts and closure until it ends", () => {
    const route = bid.world.routes[0]!;
    const c = applyCommand(bid, { kind: "counterDeal", priceUsd: deal.terms.priceUsd, transitionUsd: deal.terms.transitionUsd, commitment: { routeId: route.id, minFrequency: route.weeklyFrequency, weeks: 4 } });
    ok(c.result);
    expect(c.state.deals!.active!.terms.commitment).toMatchObject({ routeId: route.id, minFrequency: route.weeklyFrequency, weeks: 4 });
    const merged = mergeRival(c.state, { ...c.state.deals!.active!, status: "accepted", brand: "rival", closingDay: c.state.world.day });
    const floor = merged.deals!.integration!.floors[route.id]!;
    expect(floor.untilDay).toBe(merged.world.day + 28);
    const cur = merged.world.routes.find((r) => r.id === route.id)!;
    const cut = applyCommand(merged, { kind: "updateRoute", id: route.id, patch: { weeklyFrequency: floor.min - 1 } });
    expect(cut.result).toMatchObject({ ok: false, error: "route_committed" });
    expect(applyCommand(merged, { kind: "closeRoute", id: route.id }).result).toMatchObject({ ok: false, error: "route_committed" });
    expect(cur.weeklyFrequency).toBeGreaterThanOrEqual(floor.min);
    const after = { ...merged, world: { ...merged.world, day: floor.untilDay } };
    expect(applyCommand(after, { kind: "closeRoute", id: route.id }).result).toMatchObject({ ok: true });
    // The player hears two weeks ahead and on the day it ends (deep dive #32), once each.
    const said = (st: SimState) => st.pendingEvents.filter((e) => e.kind === "notice" && e.text.includes(`commitment on ${cur.origin}-${cur.destination}`)).map((e) => (e as { text: string }).text);
    const at = (d: number) => reviewDeals({ ...merged, pendingEvents: [], world: { ...merged.world, day: d } });
    expect(said(at(floor.untilDay - COMMITMENT_WARN_DAYS))).toEqual([expect.stringContaining(`ends in ${COMMITMENT_WARN_DAYS} days`)]);
    expect(said(at(floor.untilDay))).toEqual([expect.stringContaining("has ended")]);
    expect(said(at(floor.untilDay - 1))).toEqual([]);
    // A two-week commitment does not warn on the closing day, beside the merger notice that set it.
    const short: SimState = { ...merged, pendingEvents: [], deals: { ...merged.deals!, integration: { ...merged.deals!.integration!, floors: { [route.id]: { min: floor.min, untilDay: merged.deals!.integration!.day + COMMITMENT_WARN_DAYS } } } } };
    expect(said(reviewDeals({ ...short, world: { ...short.world, day: short.deals!.integration!.day } }))).toEqual([]);
  });

  it("declining sets a cooldown; a rival in cooldown does not bid; an unanswered offer lapses", () => {
    const d = applyCommand(bid, { kind: "declineDeal" });
    ok(d.result);
    expect(d.state.deals!.cooldownUntil[deal.rivalId]).toBe(bid.world.day + DEAL_PARAMS.cooldownDays);
    expect(inboundBid(d.state, rivalOf(d.state), true)).toBeNull();
    expect(d.state.deals!.nextInboundDay).toBe(bid.world.day + DEAL_PARAMS.inboundGapDays);
    let s = bid;
    while (s.world.day <= deal.replyBy) s = stepDay(s);
    expect(s.deals!.active).toBeNull();
    expect(s.deals!.log.at(-1)).toMatchObject({ status: "lapsed" });
  });

  it("the player can bid for a rival: refused below the reserve, then an ask, a counter and a deal", () => {
    // Four months in, a Medium start cannot afford even the smallest rival; give it a cash pile for the test.
    const rich: SimState = { ...s00, world: { ...s00.world, cash: s00.world.cash + 400 * M } };
    const target = rich.rivals!.airlines.find((a) => a.status === "active" && a.routes.length > 0 && rivalDealValueUsd(a) < (rich.world.cash - playerReserveUsd(rich)) / 1.5)!;
    expect(target).toBeDefined();
    const v = rivalDealValueUsd(target);
    // One limit: own cash plus the target's cash at closing, less the cheaper rebrand and the reserve. A dollar over it is refused.
    const max = maxPurchasePriceUsd(rich, target);
    expect(max).toBeGreaterThan(rich.world.cash - playerReserveUsd(rich));
    const tooMuch = applyCommand(rich, { kind: "proposeDeal", rivalId: target.id, priceUsd: max + 1 });
    expect(tooMuch.result).toMatchObject({ ok: false, error: "deal_refused" });
    expect(applyCommand(rich, { kind: "proposeDeal", rivalId: target.id, priceUsd: max }).result).toMatchObject({ ok: true });
    const p = applyCommand(rich, { kind: "proposeDeal", rivalId: target.id, priceUsd: Math.round(v) });
    ok(p.result);
    const open = p.state.deals!.active!;
    expect(open).toMatchObject({ direction: "outbound", status: "offered" });
    expect(open.terms.priceUsd).toBeGreaterThan(v); // it asks a premium
    const c = applyCommand(p.state, { kind: "counterDeal", priceUsd: open.terms.priceUsd });
    ok(c.result);
    const a = applyCommand(c.state, { kind: "acceptDeal", brand: "player" });
    ok(a.result);
    let s = a.state;
    for (let i = 0; i <= DEAL_PARAMS.closingDays; i++) s = stepDay(s);
    expect(rivalOf(s, target.id).status).toBe("acquired");
    expect(s.deals!.log.at(-1)).toMatchObject({ status: "closed", direction: "outbound" });
  });

  it("accepting a purchase counts the target's cash: the rule is the waterfall's cash at closing", () => {
    const rich: SimState = { ...s00, world: { ...s00.world, cash: s00.world.cash + 400 * M } };
    const target = rich.rivals!.airlines.find((a) => a.status === "active" && a.routes.length > 0 && a.cash > 20 * M && rivalDealValueUsd(a) < (rich.world.cash - playerReserveUsd(rich)) / 1.5)!;
    expect(target).toBeDefined();
    const p = applyCommand(rich, { kind: "proposeDeal", rivalId: target.id, priceUsd: Math.round(rivalDealValueUsd(target)) });
    ok(p.result);
    const deal = p.state.deals!.active!;
    const brand = brandCostsUsd(p.state, rivalOf(p.state, target.id)).player;
    const reserve = playerReserveUsd(p.state);
    // Own cash alone would break the reserve, but the target's cash at closing covers it: Accept must go through.
    const ownCash = deal.terms.priceUsd + brand + reserve - target.cash / 2;
    const covered: SimState = { ...p.state, world: { ...p.state.world, cash: ownCash } };
    expect(ownCash - deal.terms.priceUsd).toBeLessThan(reserve);
    ok(applyCommand(covered, { kind: "acceptDeal", brand: "player" }).result);
    // A dollar short of the reserve at closing is refused, and the message cites cash at closing.
    const short: SimState = { ...p.state, world: { ...p.state.world, cash: deal.terms.priceUsd + brand + reserve - target.cash - 1 } };
    const r = applyCommand(short, { kind: "acceptDeal", brand: "player" });
    expect(r.result).toMatchObject({ ok: false });
    expect(JSON.stringify(r.result)).toMatch(/Cash at closing would be/);
  });

  it("bids are seeded: the same day gives the same answer", () => {
    const a = inboundBid(s0, s0.rivals!.airlines[9]!);
    const b = inboundBid(s0, s0.rivals!.airlines[9]!);
    expect(JSON.stringify(a?.deals ?? null)).toBe(JSON.stringify(b?.deals ?? null));
  });
});

describe("merge fits the inherited schedule to the inherited aircraft", () => {
  it("cuts proportionally, keeps at least 1 a week, never plans over the share, leaves groups that fit or have no aircraft", () => {
    const routes = [
      { id: "a", key: "A320@FRA", frequency: 40, hoursPerTrip: 3 },
      { id: "b", key: "A320@FRA", frequency: 20, hoursPerTrip: 3 },
      { id: "c", key: "A320@FRA", frequency: 1, hoursPerTrip: 3 },
      { id: "d", key: "A319@MUC", frequency: 10, hoursPerTrip: 2 },
      { id: "e", key: "B767@FRA", frequency: 7, hoursPerTrip: 20 },
    ];
    const cap = new Map([["A320@FRA", 150], ["A319@MUC", 66.5]]);
    const out = fitInheritedFrequencies(routes, cap);
    const f = (id: string) => out.get(id) ?? routes.find((r) => r.id === id)!.frequency;
    expect((f("a") + f("b") + f("c")) * 3).toBeLessThanOrEqual(150 * MERGE_FIT_SHARE);
    expect(f("c")).toBe(1);
    expect(f("a")).toBeGreaterThan(f("b"));
    expect(out.has("d")).toBe(false);
    expect(out.has("e")).toBe(false);
  });
  it("after a default-field merge no inherited route flies under 97% of its schedule", () => {
    const s0 = runDays(startingScenario(airports, aircraftTypes, 2015), 200);
    const bid = forceInboundBid(s0)!;
    let s = applyCommand(bid, { kind: "acceptDeal", brand: "player" }).state;
    if (s.deals?.active?.status !== "accepted") s = applyCommand(bid, { kind: "acceptDeal", brand: "rival" }).state;
    const rival0 = s.rivals!.airlines.find((a) => a.id === bid.deals!.active!.rivalId)!;
    const at = { fleet: rival0.fleet.length, routes: rival0.routes.length };
    s = runDays(s, DEAL_PARAMS.closingDays + 3);
    const integ = s.deals!.integration!;
    expect(integ.trimmed?.length ?? 0).toBeGreaterThan(0);
    // The rival made no network or fleet decisions while the deal waited to close.
    expect(integ.inheritedAircraft.length).toBe(at.fleet + (rival0.orders ?? []).reduce((n, o) => n + o.count, 0));
    expect(Object.keys(s.deals!.acquiredRoutes ?? {}).length).toBeLessThanOrEqual(at.routes);
    const short = Object.keys(s.deals!.acquiredRoutes ?? {}).filter((id) => (s.routeReports[id]?.operatedFraction ?? 1) < 0.97);
    expect(short).toEqual([]);
    // Shared routes too: the rival's type flies its half as a fallback, so the summed frequency is not left to the player's type alone.
    const sharedShort = integ.duplicates.map((d) => d.routeId).filter((id) => (s.routeReports[id]?.operatedFraction ?? 1) < 0.97);
    expect(sharedShort).toEqual([]);
  }, 60000);

  it("with routes in size categories, a shared route keeps its summed frequency: the rival's type flies its half", () => {
    // As the app starts a game: size-class categories, and each route in its type's category.
    const st = startingScenario(airports, aircraftTypes, 2015, { categories: true });
    const cats = Object.values(st.planner!.categories!);
    const routeCategory = Object.fromEntries(st.world.routes.map((r) => [r.id, cats.find((c) => c.autoTypeIds.includes(r.typeId))!.id]));
    const s0 = runDays({ ...st, planner: { ...st.planner!, routeCategory } }, 90);
    const bid = forceInboundBid(s0)!;
    let s = applyCommand(bid, { kind: "acceptDeal", brand: "player" }).state;
    if (s.deals?.active?.status !== "accepted") s = applyCommand(bid, { kind: "acceptDeal", brand: "rival" }).state;
    s = runDays(s, DEAL_PARAMS.closingDays + 3);
    const dups = s.deals!.integration!.duplicates;
    expect(dups.length).toBeGreaterThan(0);
    // Before the fix LAX-HNL flew 14 of 31: the inherited B767s sat in no category, idle.
    expect(dups.filter((d) => (s.routeReports[d.routeId]?.operatedFraction ?? 1) < 0.97)).toEqual([]);
    // Every inherited type is in a category now.
    const covered = new Set(Object.values(s.planner!.categories!).flatMap((c) => c.autoTypeIds));
    expect(s.world.fleet.filter((a) => !covered.has(a.typeId)).map((a) => a.typeId)).toEqual([]);
  }, 60000);
});

describe("scripted takeover (acquisition scenario)", () => {
  it("a rival bids on the scripted day (once it can value the player), pausing the clock, and the script clears so it fires once", () => {
    const s0 = startingScenario(airports, aircraftTypes, 2015, { rivalField: "world", takeoverBidDays: 95 });
    expect(s0.deals?.scriptedBidDay).toBe(s0.world.day + 95);
    let s = runDays(s0, 94);
    expect(s.deals?.active ?? null).toBeNull();
    s = runDays({ ...s, speed: 1 }, 2);
    expect(s.deals!.active).toMatchObject({ direction: "inbound", status: "offered" });
    expect(s.speed).toBe(0);
    expect(s.deals!.scriptedBidDay).toBeUndefined();
  });
});
