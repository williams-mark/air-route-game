import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { applyCommand, runDays, startingScenario } from "../index";
import type { SimState } from "../state";
import { amenityBonus, amenityEra, amenityQualityOf, cardOffers, EMPTY_AMENITIES, stepAmenities } from "./amenities";
import { AMENITY_PARAMS as P } from "./params";

const BASE = new Map<number, SimState>();
/** A game a week in, so routes have reported passengers (the card market is sized from them). */
const start = (year = 2015): SimState => {
  if (!BASE.has(year)) BASE.set(year, runDays(startingScenario(airports, aircraftTypes, 11, { startYear: year }), 7));
  return BASE.get(year)!;
};
const ok = (s: SimState, cmd: Parameters<typeof applyCommand>[1]): SimState => {
  const r = applyCommand(s, cmd);
  expect(r.result).toMatchObject({ ok: true });
  return r.state;
};
const fleetInput = (n: number, seats = 150, ticketRevenue = 0) => ({ aircraft: Array.from({ length: n }, () => ({ seats })), blockHours: n * 10, passengers: n * 400, ticketRevenue });

describe("amenity eras", () => {
  it("gate products by sourced launch years", () => {
    expect(amenityEra(1979)).toMatchObject({ cards: false });
    expect(amenityEra(1979).loyalty).toEqual(["none"]);
    expect(amenityEra(1985).ife).toEqual(["none"]);
    expect(amenityEra(1990).ife).toContain("seatback");
    expect(amenityEra(2005).wifi).toEqual(["none"]);
    expect(amenityEra(2015).wifi).toContain("free");
  });

  it("refuse an out-of-era product", () => {
    const s = start(1979);
    expect(applyCommand(s, { kind: "setLoyalty", tier: "basic" }).result).toMatchObject({ ok: false, error: "invalid_amenity" });
    expect(applyCommand(s, { kind: "setWifi", level: "paid" }).result).toMatchObject({ ok: false });
  });
});

describe("amenity commands", () => {
  it("are absent by default, so the daily step ignores them", () => {
    const s = start();
    expect(s.amenities).toBeUndefined();
    expect(stepAmenities(s, fleetInput(3))).toBeNull();
    expect(amenityQualityOf(s)).toBeUndefined();
  });

  it("open lounges at hubs only", () => {
    const s = start();
    expect(applyCommand(s, { kind: "setLounge", airportId: "SFO", open: true }).result).toMatchObject({ ok: false, error: "not_a_hub" });
    const s2 = ok(s, { kind: "setLounge", airportId: "LAX", open: true });
    expect(s2.amenities?.lounges).toEqual(["LAX"]);
    expect(applyCommand(s2, { kind: "setLounge", airportId: "LAX", open: true }).result).toMatchObject({ ok: false });
    expect(ok(s2, { kind: "setLounge", airportId: "LAX", open: false }).amenities?.lounges).toEqual([]);
  });

  it("need a loyalty programme for a card deal, and keep it while one runs", () => {
    let s = start();
    expect(cardOffers(s, "classic")).toEqual([]);
    expect(applyCommand(s, { kind: "signCardDeal", product: "classic", bank: "Larkspur Bank" }).result).toMatchObject({ ok: false });
    s = ok(s, { kind: "setLoyalty", tier: "basic" });
    const offers = cardOffers(s, "classic");
    expect(offers).toHaveLength(3);
    expect(cardOffers(s, "classic")).toEqual(offers); // seeded, so stable
    const best = offers[0]!;
    const cash = s.world.cash;
    s = ok(s, { kind: "signCardDeal", product: "classic", bank: best.bank });
    expect(s.world.cash).toBe(cash + best.bonusUsd);
    expect(best.bonusUsd).toBeGreaterThan(0);
    expect(applyCommand(s, { kind: "signCardDeal", product: "classic", bank: offers[1]!.bank }).result).toMatchObject({ ok: false });
    expect(applyCommand(s, { kind: "setLoyalty", tier: "none" }).result).toMatchObject({ ok: false });
    s = ok(s, { kind: "endCardDeal", product: "classic" });
    ok(s, { kind: "setLoyalty", tier: "none" });
  });

  it("have no bank offers before anyone has flown", () => {
    const s = ok(startingScenario(airports, aircraftTypes, 11), { kind: "setLoyalty", tier: "basic" });
    expect(cardOffers(s, "classic")).toEqual([]);
  });

  it("refuse an unknown bank", () => {
    const s = ok(start(), { kind: "setLoyalty", tier: "elite" });
    expect(applyCommand(s, { kind: "signCardDeal", product: "premium", bank: "Nobody Bank" }).result).toMatchObject({ ok: false, error: "unknown_offer" });
  });
});

describe("the daily amenity step", () => {
  it("fits a new system a few aircraft a week, and charges only for fitted aircraft", () => {
    const s = ok(start(), { kind: "setIfe", level: "seatback" });
    const d1 = stepAmenities(s, fleetInput(21))!;
    expect(d1.amenities.ifeFitted).toBeCloseTo(P.retrofitPerWeek / 7 / 21);
    expect(d1.costUsd).toBeCloseTo(P.seatbackPerSeatDay * 21 * 150 * d1.amenities.ifeFitted);
    let a = s;
    for (let i = 0; i < 60; i++) a = { ...a, amenities: stepAmenities(a, fleetInput(21))!.amenities };
    expect(a.amenities!.ifeFitted).toBe(1);
  });

  it("switching paid to free Wi-Fi keeps the fitted aircraft", () => {
    let s = ok(start(), { kind: "setWifi", level: "paid" });
    s = { ...s, amenities: { ...s.amenities!, wifiFitted: 0.5 } };
    expect(ok(s, { kind: "setWifi", level: "free" }).amenities!.wifiFitted).toBe(0.5);
  });

  it("charges lounges and loyalty, and earns card fees as cardholders grow", () => {
    let s = ok(start(), { kind: "setLoyalty", tier: "basic" });
    s = ok(s, { kind: "setLounge", airportId: "LAX", open: true });
    const d = stepAmenities(s, fleetInput(5, 150, 1e6))!;
    expect(d.costUsd).toBeCloseTo(P.loungePerDay + P.loyaltyFixedPerDay.basic + P.loyaltyRevenueShare.basic * 1e6);
    s = ok(s, { kind: "signCardDeal", product: "classic", bank: cardOffers(s, "classic")[1]!.bank });
    let members = 0;
    let rev = 0;
    for (let i = 0; i < 200; i++) {
      const step = stepAmenities(s, fleetInput(5))!;
      expect(step.amenities.members.classic!).toBeGreaterThan(members);
      members = step.amenities.members.classic!;
      expect(step.revenueUsd).toBeGreaterThan(rev);
      rev = step.revenueUsd;
      s = { ...s, amenities: step.amenities };
    }
  });

  it("ends an expired card deal with a notice, and cardholders drift away", () => {
    let s = ok(start(), { kind: "setLoyalty", tier: "basic" });
    s = ok(s, { kind: "signCardDeal", product: "classic", bank: cardOffers(s, "classic")[0]!.bank });
    s = { ...s, amenities: { ...s.amenities!, members: { classic: 50_000 } } };
    const end = s.amenities!.cards[0]!.endDay;
    s = { ...s, world: { ...s.world, day: end } };
    const d = stepAmenities(s, fleetInput(5))!;
    expect(d.amenities.cards).toEqual([]);
    expect(d.notices.join(" ")).toMatch(/ended/);
    expect(d.amenities.members.classic!).toBeLessThan(50_000);
    expect(stepAmenities({ ...s, amenities: d.amenities }, fleetInput(5))!.notices).toEqual([]);
  });

  it("books amenity costs in the day's finance and stays deterministic", () => {
    let s = ok(start(), { kind: "setLounge", airportId: "LAX", open: true });
    s = ok(s, { kind: "setLoyalty", tier: "elite" });
    const a = runDays(s, 10);
    const b = runDays(s, 10);
    expect(a).toEqual(b);
    expect(a.amenities!.lastCostUsd).toBeGreaterThan(P.loungePerDay);
    const plain = runDays(start(), 10);
    expect(a.world.cash).toBeLessThan(plain.world.cash);
  });
});

describe("the amenity quality bonus", () => {
  it("is zero without amenities and rewards long-haul IFE more than short hops", () => {
    expect(amenityBonus(undefined, "LAX", "SFO", 500)).toBe(0);
    const q = { ...amenityQualityOf({ ...start(), amenities: { ...EMPTY_AMENITIES, ife: "seatback", ifeFitted: 1 } })! };
    expect(amenityBonus(q, "LAX", "SFO", 540)).toBe(0);
    expect(amenityBonus(q, "LAX", "HNL", 4100)).toBeCloseTo(P.ifeQuality.seatback);
  });

  it("gives lounges and hub loyalty only on routes touching the hub", () => {
    const s = { ...start(), amenities: { ...EMPTY_AMENITIES, lounges: ["LAX"], loyalty: "basic" as const } };
    const q = amenityQualityOf(s)!;
    expect(amenityBonus(q, "LAX", "SFO", 540)).toBeGreaterThan(amenityBonus(q, "SFO", "SAN", 700));
  });

  it("wins passengers in the live demand model", () => {
    const pax = (x: SimState) => Object.values(x.routeReports).reduce((t, r) => t + r.evaluation.passengersPerWeek, 0);
    const plain = runDays(start(), 7);
    const rich = { ...start(), amenities: { ...EMPTY_AMENITIES, ife: "seatback" as const, ifeFitted: 1, wifi: "free" as const, wifiFitted: 1, loyalty: "elite" as const, lounges: ["LAX"] } };
    expect(pax(runDays(rich, 7))).toBeGreaterThan(pax(plain));
  });
});
