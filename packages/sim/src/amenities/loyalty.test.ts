import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { applyCommand, makeSave, modelRouteReports, parseSave, runDays, startingScenario, stringifySave } from "../index";
import type { SimState } from "../state";
import { amenitiesOf, cardDealForecast, cardYearEstimate, cardholderYears, cardOffers, earlyExitRepayment, ledgerTotals, type AmenityState } from "./amenities";
import { previewAmenities } from "./preview";
import { AMENITY_PARAMS as P } from "./params";

let BASE: SimState | null = null;
const start = (): SimState => (BASE ??= runDays(startingScenario(airports, aircraftTypes, 11, { startYear: 2015 }), 7));
const ok = (s: SimState, cmd: Parameters<typeof applyCommand>[1]): SimState => {
  const r = applyCommand(s, cmd);
  expect(r.result).toMatchObject({ ok: true });
  return r.state;
};
const withLoyalty = () => ok(start(), { kind: "setLoyalty", tier: "basic" });

describe("card deal exits", () => {
  it("repay the unearned share of the signing payment, so signing and ending cannot mint cash", () => {
    let s = withLoyalty();
    const bank = cardOffers(s, "classic")[0]!.bank;
    const cash = s.world.cash;
    for (let i = 0; i < 10; i++) {
      s = ok(s, { kind: "signCardDeal", product: "classic", bank });
      s = ok(s, { kind: "endCardDeal", product: "classic" });
    }
    expect(Math.abs(s.world.cash - cash)).toBeLessThan(10);
  });

  it("repay pro rata part-way through the term and nothing after expiry", () => {
    const deal = { product: "classic" as const, bank: "X", feePerMember: 50, bonusUsd: 1_000_000, startDay: 100, endDay: 1100 };
    expect(earlyExitRepayment(deal, 100)).toBe(1_000_000);
    expect(earlyExitRepayment(deal, 600)).toBe(500_000);
    expect(earlyExitRepayment(deal, 1100)).toBe(0);
  });
});

describe("the service ledger", () => {
  it("books each day's lines and the card cash, and keeps 30 days", () => {
    let s = ok(withLoyalty(), { kind: "setLounge", airportId: "LAX", open: true });
    const offer = cardOffers(s, "classic")[1]!;
    s = ok(s, { kind: "signCardDeal", product: "classic", bank: offer.bank });
    s = runDays(s, 40);
    const a = amenitiesOf(s);
    expect(a.ledger).toHaveLength(30);
    const t = ledgerTotals(a);
    expect(t.lounges).toBeCloseTo(30 * P.loungePerDay);
    expect(t.upfront).toBe(0); // signed 40 days ago, outside the window
    expect(t.cardFees).toBeGreaterThan(0);
    expect(t.cardholdersEnd).toBeGreaterThan(t.cardholdersStart);
    expect(a.ledger!.at(-1)!.loyalty + a.ledger!.at(-1)!.lounges + a.ledger!.at(-1)!.ife + a.ledger!.at(-1)!.wifi).toBeCloseTo(a.lastCostUsd!);
  });

  it("books signing and repayment on the day", () => {
    let s = withLoyalty();
    const offer = cardOffers(s, "classic")[0]!;
    s = ok(s, { kind: "signCardDeal", product: "classic", bank: offer.bank });
    expect(ledgerTotals(amenitiesOf(s)).upfront).toBe(offer.bonusUsd);
    s = ok(s, { kind: "endCardDeal", product: "classic" });
    expect(ledgerTotals(amenitiesOf(s)).repaid).toBe(offer.bonusUsd);
  });
});

describe("the card deal forecast", () => {
  it("matches the daily step's cardholder growth", () => {
    const market = 50_000;
    const days = 400;
    let m = 1000;
    let sum = 0;
    const d = 1 - (1 - P.cardGrowthPerMonth) ** (1 / 30.4375);
    for (let t = 0; t < days; t++) { m += (market - m) * d; sum += m; }
    expect(cardholderYears(1000, market, days)).toBeCloseTo(sum / 365.25, 6);
  });

  it("ranks low, base and high take-up, and includes the signing payment", () => {
    const s = withLoyalty();
    const offer = cardOffers(s, "classic")[0]!;
    const f = cardDealForecast(s, offer);
    expect(f.low.total).toBeLessThan(f.base.total);
    expect(f.base.total).toBeLessThan(f.high.total);
    expect(f.base.total).toBeCloseTo(offer.bonusUsd + offer.feePerMember * f.base.cardholderYears);
    expect(f.termYears).toBe(P.cardTermYears);
  });
});

describe("the amenity preview", () => {
  it("is zero for an unchanged setup", () => {
    const s = withLoyalty();
    const p = previewAmenities(s, amenitiesOf(s));
    expect(p.weekly.passengers).toBeCloseTo(0, 6);
    expect(p.profit30).toBeCloseTo(0, 6);
  });

  it("shows the same passenger change the live model reports once the tier is applied", () => {
    const s = withLoyalty();
    const cand: AmenityState = { ...amenitiesOf(s), loyalty: "elite" };
    const p = previewAmenities(s, cand);
    const after = ok(s, { kind: "setLoyalty", tier: "elite" });
    const pax = (x: SimState) => Object.values(modelRouteReports(x)).reduce((t, r) => t + r.evaluation.passengersPerWeek, 0);
    expect(p.weekly.passengers).toBeCloseTo(pax(after) - pax(s), 6);
    expect(p.weekly.passengers).toBeGreaterThan(0);
    expect(p.dailyCost.candidate).toBeGreaterThan(p.dailyCost.current);
    expect(p.fitWeeks).toBe(0);
    expect(p.example).not.toBeNull();
    // Per route: the same two runs, so the routes add up to the network change and the example is one of them.
    expect(Object.values(p.byRoute).reduce((t, x) => t + x, 0)).toBeCloseTo(p.weekly.passengers, 6);
    expect(p.byRoute[p.example!.routeId]).toBeCloseTo(p.example!.passengers, 9);
  });

  it("says how long a new system takes to fit", () => {
    const s = start();
    const p = previewAmenities(s, { ...amenitiesOf(s), ife: "seatback" });
    expect(p.fitWeeks).toBe(Math.ceil(s.world.fleet.filter((a) => a.status !== "delivery").length / P.retrofitPerWeek));
    expect(p.dailyCost.candidate).toBeGreaterThan(0);
  });

  it("estimates a year of card money per tier: none without a programme, more with elite tiers, running deals at their own rate", () => {
    const s = start();
    expect(cardYearEstimate(s, "none")).toEqual({ payments: 0, signing: 0 });
    const basic = cardYearEstimate(s, "basic");
    const elite = cardYearEstimate(s, "elite");
    expect(basic.payments).toBeGreaterThan(0);
    expect(elite.payments / basic.payments).toBeCloseTo(P.eliteCardBoost, 5);
    expect(elite.signing / basic.signing).toBeCloseTo(P.eliteCardBoost, 5);
  });
});

describe("one co-brand agreement from signing to expiry", () => {
  it("survives a save and load, stops paying at expiry, renews with a fresh signing payment, and keeps its terms on a downgrade", () => {
    let s = ok(start(), { kind: "setLoyalty", tier: "elite" });
    const offer = cardOffers(s, "classic")[1]!;
    s = ok(s, { kind: "signCardDeal", product: "classic", bank: offer.bank });
    const deal = amenitiesOf(s).cards[0]!;
    expect(deal).toMatchObject({ bank: offer.bank, feePerMember: offer.feePerMember, bonusUsd: offer.bonusUsd });
    s = runDays(s, 5);
    // Reload: the whole state round-trips through the save file, ledger and deal terms included.
    const parsed = parseSave(stringifySave(makeSave(s, { appVersion: "test", savedAt: "x" })));
    if (!parsed.ok) throw new Error(parsed.message);
    expect(parsed.save.state.amenities).toEqual(s.amenities);
    s = parsed.save.state;
    // Downgrade keeps the signed terms.
    s = ok(s, { kind: "setLoyalty", tier: "basic" });
    expect(amenitiesOf(s).cards[0]).toEqual(deal);
    // Bring expiry close (five years of days would make this test slow), then run past it.
    const end = s.world.day + 3;
    s = { ...s, amenities: { ...amenitiesOf(s), cards: [{ ...deal, endDay: end }] } };
    s = runDays(s, 6);
    const led = amenitiesOf(s).ledger!;
    expect(led.find((e) => e.day === end - 1)!.cardFees).toBeGreaterThan(0);
    expect(led.filter((e) => e.day >= end).every((e) => e.cardFees === 0)).toBe(true);
    expect(amenitiesOf(s).cards).toHaveLength(0);
    expect(earlyExitRepayment({ ...deal, endDay: end }, end)).toBe(0);
    // Renewal is a new agreement: a new signing payment for a new five-year term, and the cardholders carry over.
    const holders = amenitiesOf(s).members.classic ?? 0;
    expect(holders).toBeGreaterThan(0);
    const renew = cardOffers(s, "classic")[0]!;
    const cash = s.world.cash;
    s = ok(s, { kind: "signCardDeal", product: "classic", bank: renew.bank });
    expect(s.world.cash - cash).toBe(renew.bonusUsd);
    expect(amenitiesOf(s).members.classic).toBe(holders);
    expect(amenitiesOf(s).cards[0]!.endDay - s.world.day).toBe(Math.round(P.cardTermYears * 365.25));
  });
});
